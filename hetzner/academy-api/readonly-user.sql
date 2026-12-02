-- run once as the Postgres admin, replace the password first
CREATE ROLE academy_ro LOGIN PASSWORD 'REPLACE_WITH_LONG_RANDOM';
GRANT CONNECT ON DATABASE zecurx_platform TO academy_ro;
GRANT USAGE ON SCHEMA public TO academy_ro;
GRANT SELECT ON public.courses TO academy_ro;
