-- Logins made by the old invite form were marked verified and carried a
-- password the inviter chose. Any that still wait for their first password
-- change must prove the address with an emailed code instead, which drops
-- that password (Better Auth's email-code sign-in revokes unproven passwords).
update "user" set "emailVerified" = false
where id in (select user_id from login_requirements where must_change_password = true);

delete from "session"
where "userId" in (select user_id from login_requirements where must_change_password = true);

update login_requirements set must_change_password = false where must_change_password = true;
