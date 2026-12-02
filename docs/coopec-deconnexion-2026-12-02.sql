-- ==========================================================================
-- COOPEC déconnectée de la base du site (2 décembre 2026, demande de Christian :
-- « Déconnecte COOPEC sur le site », choix « Couper l'accès à la base »).
-- Rien n'est effacé : les tables documents, profils et compteurs, leurs lignes et les fonctions
-- restent en place. Seuls les droits d'accès depuis l'extérieur (rôles anon et authenticated)
-- sont retirés, et les sessions du compte COOPEC sont fermées.
-- Le site (tables site_*, fonction est_admin_site, médias) n'est pas concerné.
-- Ce fichier n'est pas publié sur le site (les fichiers .sql sont exclus par .assetsignore).
-- ==========================================================================

-- 1. Coupure (appliquée le 2 décembre 2026)
begin;
revoke all on table public.documents, public.profils, public.compteurs from anon, authenticated;
revoke execute on function public.creer_compte(text, text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.desactiver_compte(text) from public, anon, authenticated;
revoke execute on function public.enregistrer_profil(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.reserver_bloc(text, integer) from public, anon, authenticated;
revoke execute on function public.profil_agence() from public, anon, authenticated;
revoke execute on function public.profil_role() from public, anon, authenticated;
-- sessions des comptes qui ont un profil COOPEC et ne sont pas membres de l'équipe du site
delete from auth.refresh_tokens where user_id in (
  select u.id::text from auth.users u
  where exists (select 1 from public.profils p where p.user_id = u.id)
    and not exists (select 1 from public.site_admins a where lower(a.email) = lower(u.email)));
delete from auth.sessions where user_id in (
  select u.id from auth.users u
  where exists (select 1 from public.profils p where p.user_id = u.id)
    and not exists (select 1 from public.site_admins a where lower(a.email) = lower(u.email)));
commit;

-- 2. Pour rétablir l'accès (NE PAS exécuter sans décision ; la faille décrite dans
--    securite-coopec-2026-11-22.sql reviendrait si on ne l'applique pas aussi)
-- begin;
-- grant select, insert, update, delete on table public.documents, public.profils, public.compteurs to authenticated;
-- grant execute on function public.creer_compte(text, text, text, text, text, text, text), public.desactiver_compte(text),
--   public.enregistrer_profil(uuid, text, text, text, text, text), public.reserver_bloc(text, integer),
--   public.profil_agence(), public.profil_role() to authenticated;
-- commit;
-- Le compte COOPEC devra ensuite se reconnecter.
