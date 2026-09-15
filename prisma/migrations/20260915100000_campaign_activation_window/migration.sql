-- A campaign now carries the instant it is allowed to answer comments from.
-- New campaigns look back 48 hours; a campaign switched back on starts at the
-- moment it was switched on, so enabling one can never replay a backlog.
ALTER TABLE "Automation" ADD COLUMN "answerCommentsSince" TIMESTAMP(3);

-- Every campaign that exists right now has already run: give it the same
-- "only what comes next" guarantee as a re-enabled one.
UPDATE "Automation" SET "answerCommentsSince" = NOW();

-- A failed DM is only safe to retry when it provably never reached Instagram.
ALTER TABLE "DmLog" ADD COLUMN "retryable" BOOLEAN NOT NULL DEFAULT false;
