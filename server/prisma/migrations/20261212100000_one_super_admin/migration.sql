-- The lab has exactly one Super Admin. The database refuses a second one.
CREATE UNIQUE INDEX "users_one_super_admin" ON "users" ("role") WHERE "role" = 'SUPER_ADMIN';
