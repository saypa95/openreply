-- Disconnecting an Instagram account used to delete the account row, and every
-- campaign cascaded away with it (along with its DM logs, tracked links and
-- follower history). Disconnect now only clears the stored token, and this
-- constraint makes the destructive path impossible to reach by accident.
ALTER TABLE "Automation" DROP CONSTRAINT "Automation_instagramAccountId_fkey";

ALTER TABLE "Automation" ADD CONSTRAINT "Automation_instagramAccountId_fkey"
  FOREIGN KEY ("instagramAccountId") REFERENCES "InstagramAccount"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
