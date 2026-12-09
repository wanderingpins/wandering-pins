-- Profile photo: an optional picture the user adds at the top of My pins
-- (see User.avatarPath in schema.prisma). Additive only: one new nullable
-- column, nothing existing changes. The code that ships with this reads the
-- column on every signed-in page, so run this in the Supabase SQL editor
-- BEFORE that code deploys (the old code ignores it, so running it early is
-- harmless).

-- AlterTable
ALTER TABLE "users" ADD COLUMN "avatar_path" TEXT;
