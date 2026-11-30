-- Member options: hide the from/to pages in the screenshot table; or count days only (no pages,
-- from/to or khatmas) when the daily pages are left empty. members.daily keeps its 1–604 rule.
ALTER TABLE members ADD COLUMN hide_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN days_only INTEGER NOT NULL DEFAULT 0;

-- Group options: the weekly card's minimum reading days, and the Kahf / Mulk columns
ALTER TABLE groups ADD COLUMN week_min INTEGER NOT NULL DEFAULT 4 CHECK (week_min BETWEEN 1 AND 7);
ALTER TABLE groups ADD COLUMN show_kahf INTEGER NOT NULL DEFAULT 1;
ALTER TABLE groups ADD COLUMN show_mulk INTEGER NOT NULL DEFAULT 1;
