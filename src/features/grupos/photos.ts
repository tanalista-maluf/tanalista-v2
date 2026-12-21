import crypto from 'crypto'
import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/types/database'
import { isGroupManager } from './roles'

// Fotos do grupo, sem nada de transporte: usado pelas server actions do site.
// Espaço fixo (MAX_GROUP_PHOTOS), só dono/Gestor envia ou apaga. Mesmo esquema
// de upload de event_photos: link assinado do Storage, a foto sobe direto do
// navegador e depois o servidor registra (migration 20261220000001).

export const MAX_GROUP_PHOTOS = 5
export const MAX_GROUP_PHOTO_BYTES = 4 * 1024 * 1024 // 4MB por foto

const BUCKET = 'group-photos'
const PHOTO_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

type UserClient = SupabaseClient<Database>

async function assertManager(supabase: UserClient, userId: string, groupId: string): Promise<{ error: string } | null> {
  const { data: membership } = await supabase
    .from('group_members')
    .select('role')
    .eq('group_id', groupId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!isGroupManager(membership?.role)) return { error: 'Apenas o dono ou Gestores do grupo podem enviar fotos.' }
  return null
}

export async function getGroupPhotos(groupId: string, supabase: UserClient) {
  const { data } = await supabase
    .from('group_photos')
    .select('id, storage_path, file_size, created_at, profiles(full_name, username, avatar_url)')
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })

  return data ?? []
}

// 1. Autoriza o envio (dono/Gestor, espaço ainda disponível) e devolve o link assinado
export async function createGroupPhotoUpload(
  supabase: UserClient,
  userId: string,
  groupId: string,
  input: { mimeType: string; size: number }
): Promise<{ error: string } | { path: string; token: string }> {
  if (!(input.size > 0)) return { error: 'Nenhum arquivo selecionado.' }
  if (input.size > MAX_GROUP_PHOTO_BYTES) return { error: 'Cada foto pode ter no máximo 4MB.' }
  const ext = PHOTO_TYPES[input.mimeType]
  if (!ext) return { error: 'Formato inválido. Use JPG, PNG ou WebP.' }

  const managerCheck = await assertManager(supabase, userId, groupId)
  if (managerCheck) return managerCheck

  const { count } = await createAdminClient()
    .from('group_photos')
    .select('id', { count: 'exact', head: true })
    .eq('group_id', groupId)
  if ((count ?? 0) >= MAX_GROUP_PHOTOS) {
    return { error: `Limite de ${MAX_GROUP_PHOTOS} fotos do grupo atingido. Apague uma foto antes de enviar outra.` }
  }

  const path = `${groupId}/${userId}/${crypto.randomUUID()}.${ext}`
  const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) {
    console.error('[GRUPO-FOTOS] signed upload error:', error)
    return { error: 'Erro ao preparar o envio da foto.' }
  }
  return { path, token: data.token }
}

// 2. Depois do envio, registra a foto com o tamanho real do arquivo
export async function confirmGroupPhotoUpload(
  supabase: UserClient,
  userId: string,
  groupId: string,
  path: string
): Promise<{ error: string } | { success: true; url: string; size: number }> {
  const managerCheck = await assertManager(supabase, userId, groupId)
  if (managerCheck) return managerCheck

  const folder = `${groupId}/${userId}`
  const name = path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : ''
  if (!name || name.includes('/')) return { error: 'Foto inválida.' }

  const storage = createAdminClient().storage.from(BUCKET)
  const { data: files } = await storage.list(folder, { search: name, limit: 1 })
  const file = files?.find((item) => item.name === name)
  if (!file) return { error: 'A foto não chegou. Tente enviar de novo.' }
  const size = Number((file.metadata as { size?: number } | null)?.size ?? 0)

  const { count } = await createAdminClient()
    .from('group_photos')
    .select('id', { count: 'exact', head: true })
    .eq('group_id', groupId)
  if ((count ?? 0) >= MAX_GROUP_PHOTOS) {
    await storage.remove([path])
    return { error: `Limite de ${MAX_GROUP_PHOTOS} fotos do grupo atingido. Apague uma foto antes de enviar outra.` }
  }

  const url = storage.getPublicUrl(path).data.publicUrl
  const { error } = await createAdminClient().from('group_photos').insert({
    group_id: groupId,
    user_id: userId,
    storage_path: url,
    storage_key: path,
    file_size: size,
  })
  if (error) {
    await storage.remove([path])
    return { error: 'Erro ao salvar a foto.' }
  }

  revalidatePath(`/grupos/${groupId}`)
  return { success: true, url, size }
}

export async function deleteGroupPhoto(
  supabase: UserClient,
  userId: string,
  groupId: string,
  photoId: string
): Promise<{ error: string } | { success: true }> {
  const managerCheck = await assertManager(supabase, userId, groupId)
  if (managerCheck) return managerCheck

  const admin = createAdminClient()
  const { data: photo } = await admin
    .from('group_photos')
    .select('storage_key, group_id')
    .eq('id', photoId)
    .maybeSingle()

  if (!photo || photo.group_id !== groupId) return { error: 'Foto não encontrada.' }

  await admin.storage.from(BUCKET).remove([photo.storage_key])
  await admin.from('group_photos').delete().eq('id', photoId)

  revalidatePath(`/grupos/${groupId}`)
  return { success: true }
}
