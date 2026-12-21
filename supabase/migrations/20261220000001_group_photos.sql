-- Fotos do grupo: espaço fixo de até 5 fotos por grupo, envio restrito a
-- dono/Gestores (mesmo papel que já cria eventos do grupo). Segue o mesmo
-- padrão de event_photos/event-photos: bucket público no Storage, sem policy
-- de escrita (o servidor confere o papel e devolve link de envio assinado).

CREATE TABLE IF NOT EXISTS group_photos (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  storage_key  TEXT NOT NULL,
  file_size    INTEGER,
  created_at   TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS group_photos_group_id_idx ON group_photos(group_id);

ALTER TABLE group_photos ENABLE ROW LEVEL SECURITY;

-- Mesma regra de visibilidade do grupo: público é pra todo mundo, privado só
-- pra membro (reaproveita is_group_member, já SECURITY DEFINER, sem recursão).
DROP POLICY IF EXISTS "group_photos_select" ON group_photos;
CREATE POLICY "group_photos_select" ON group_photos FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM groups WHERE groups.id = group_photos.group_id AND groups.visibility = 'PUBLIC')
    OR is_group_member(group_photos.group_id, auth.uid())
  );

DROP POLICY IF EXISTS "group_photos_service_role" ON group_photos;
CREATE POLICY "group_photos_service_role" ON group_photos
  USING (auth.role() = 'service_role');

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'group-photos',
  'group-photos',
  true,
  4194304, -- 4MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public group photo read" ON storage.objects;
CREATE POLICY "Public group photo read" ON storage.objects
  FOR SELECT USING (bucket_id = 'group-photos');
