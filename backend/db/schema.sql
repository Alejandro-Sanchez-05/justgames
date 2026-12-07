-- ============================================================
-- Just Games: PostgreSQL schema
-- Run with:  npm run db:setup   (or paste into any PostgreSQL client)
-- Safe to run more than once: it drops and recreates the tables.
-- ============================================================
DROP TABLE IF EXISTS inquiries, listings, bans, reports, votes, comments, posts, users CASCADE;

-- Accounts. password_hash is a bcrypt hash, never the password.
CREATE TABLE users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      VARCHAR(20)  NOT NULL,
  email         VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(10)  NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin')),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_users_email UNIQUE (email)
);
CREATE UNIQUE INDEX uq_users_username ON users (lower(username));   -- "Bob" and "bob" are the same name

-- Forum posts. Written by an account (user_id) or by an anonymous visitor (anon_id, a private tracking ID).
CREATE TABLE posts (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id),
  anon_id    CHAR(16),
  ip_hash    CHAR(64),                      -- salted hash of the IP address, never the raw address
  slug       VARCHAR(40),                   -- friendly address used by the sample threads
  base_score INTEGER NOT NULL DEFAULT 0,    -- starting score of sample threads; real votes are added on top
  title      VARCHAR(120) NOT NULL,
  body       TEXT NOT NULL,
  category   VARCHAR(30)  NOT NULL CHECK (category IN ('Discussion', 'Help', 'News', 'Off-topic')),
  created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  edited_at  TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,                   -- deleting hides the post but keeps the evidence for moderators
  CONSTRAINT ck_posts_author CHECK (user_id IS NOT NULL OR anon_id IS NOT NULL)
);
CREATE UNIQUE INDEX ux_posts_slug ON posts (slug) WHERE slug IS NOT NULL;
CREATE INDEX ix_posts_created ON posts (created_at DESC);

CREATE TABLE comments (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    INTEGER REFERENCES users(id),
  anon_id    CHAR(16),
  ip_hash    CHAR(64),
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at  TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT ck_comments_author CHECK (user_id IS NOT NULL OR anon_id IS NOT NULL)
);
CREATE INDEX ix_comments_post ON comments (post_id, created_at);

-- Many-to-many between users and posts: one vote per user per post.
CREATE TABLE votes (
  user_id    INTEGER  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id    INTEGER  NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  value      SMALLINT NOT NULL CHECK (value IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE reports (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type             VARCHAR(10) NOT NULL CHECK (type IN ('post', 'comment')),
  post_id          INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  comment_id       INTEGER REFERENCES comments(id) ON DELETE CASCADE,
  reason           VARCHAR(40)  NOT NULL,
  details          VARCHAR(500),
  reporter_user_id INTEGER REFERENCES users(id),
  reporter_anon_id CHAR(16),
  reporter_ip_hash CHAR(64),
  reported_user_id INTEGER REFERENCES users(id),
  reported_anon_id CHAR(16),
  reported_ip_hash CHAR(64),
  snapshot_text    VARCHAR(500),            -- the content as it was when reported
  status           VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- one report per person per item; signed-in and anonymous reporters are counted separately
CREATE UNIQUE INDEX ux_reports_user ON reports (reporter_user_id, type, post_id, COALESCE(comment_id, 0)) WHERE reporter_user_id IS NOT NULL;
CREATE UNIQUE INDEX ux_reports_anon ON reports (reporter_anon_id, type, post_id, COALESCE(comment_id, 0)) WHERE reporter_anon_id IS NOT NULL;

CREATE TABLE bans (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id),
  anon_id    CHAR(16),
  ip_hash    CHAR(64),
  reason     VARCHAR(200),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,                   -- empty = permanent
  CONSTRAINT ck_bans_target CHECK (user_id IS NOT NULL OR anon_id IS NOT NULL OR ip_hash IS NOT NULL)
);

-- Game listings for sale. One seller (user) has many listings.
CREATE TABLE listings (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug        VARCHAR(40),
  seller_id   INTEGER NOT NULL REFERENCES users(id),
  title       VARCHAR(100) NOT NULL,
  platform    VARCHAR(40)  NOT NULL,
  price       NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  condition   VARCHAR(20)  NOT NULL CHECK (condition IN ('New', 'Like new', 'Used', 'Fair', 'For parts')),
  format      VARCHAR(40),
  region      VARCHAR(60),
  age_rating  VARCHAR(40),
  included    VARCHAR(120),
  image       VARCHAR(260),
  about       TEXT,
  description TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ,
  sold_at     TIMESTAMPTZ,
  deleted_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX ux_listings_slug ON listings (slug) WHERE slug IS NOT NULL;

-- Messages from buyers to the seller of a listing.
CREATE TABLE inquiries (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id   INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  from_user_id INTEGER NOT NULL REFERENCES users(id),
  message      VARCHAR(1000) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
