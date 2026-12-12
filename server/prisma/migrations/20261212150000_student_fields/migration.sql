-- A student needs only a name, a NIAT ID and a year. An email is added when they are given a login.
ALTER TABLE "students" ALTER COLUMN "email" DROP NOT NULL, ALTER COLUMN "department" DROP NOT NULL;
-- BTech lasts four years.
ALTER TABLE "students" ADD CONSTRAINT "students_year_1_to_4" CHECK ("year" BETWEEN 1 AND 4);
