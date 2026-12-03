-- ALTER DEFAULT PRIVILEGES por schema não retira o EXECUTE que o Postgres dá a PUBLIC. As funções criadas depois
-- da 005 ficaram executáveis por visitantes; aqui só os GRANTs explícitos continuam valendo.
revoke execute on all functions in schema public from public;
alter default privileges revoke execute on functions from public;
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;
