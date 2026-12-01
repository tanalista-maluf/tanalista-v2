-- Eventos "técnicos"/de teste da plataforma: nunca aparecem na listagem de
-- usuários comuns (getEvents em src/features/eventos/queries.ts sempre filtra
-- is_test = false). Só podem nascer com is_test = true pelo admin — a página
-- /admin/eventos/novo cria o evento pelo client do usuário comum (igual a
-- qualquer evento) e, só depois, marca is_test = true por um UPDATE separado
-- com o client do service_role, só executado se o e-mail de quem chamou
-- estiver em ADMIN_EMAILS (createEventAction confere isso).
--
-- SELECT liberado pra anon/authenticated porque getEvents roda com o client
-- do usuário comum e precisa comparar a coluna no WHERE; sem INSERT/UPDATE
-- pra esse papel, authenticated nunca grava a flag, nem no próprio evento.
ALTER TABLE events ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;

GRANT SELECT (is_test) ON events TO anon, authenticated;
