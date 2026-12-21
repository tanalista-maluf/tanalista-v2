'use client'

import { useRef, useState } from 'react'
import { Camera, ImageOff, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { UserAvatar } from '@/components/ui/user-avatar'
import {
  confirmGroupPhotoUploadAction,
  createGroupPhotoUploadAction,
  deleteGroupPhotoAction,
} from '../actions'

interface Photo {
  id: string
  storage_path: string
  file_size: number | null
  created_at: string | null
  profiles: { full_name?: string | null; username?: string | null; avatar_url?: string | null } | null
}

interface Props {
  groupId: string
  photos: Photo[]
  canUpload: boolean
  maxPhotos: number
}

async function compressImage(file: File, maxSizeKB = 900): Promise<File> {
  if (file.size <= maxSizeKB * 1024) return file
  return new Promise((resolve) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      const canvas = document.createElement('canvas')
      let { width, height } = img
      const maxDim = 1920
      if (width > maxDim || height > maxDim) {
        if (width > height) { height = Math.round((height * maxDim) / width); width = maxDim }
        else { width = Math.round((width * maxDim) / height); height = maxDim }
      }
      canvas.width = width
      canvas.height = height
      canvas.getContext('2d')!.drawImage(img, 0, 0, width, height)
      canvas.toBlob(
        (blob) => resolve(blob ? new File([blob], file.name, { type: 'image/jpeg' }) : file),
        'image/jpeg',
        0.82
      )
    }
    img.src = url
  })
}

async function uploadPhoto(file: File, groupId: string): Promise<{ error: string } | { url: string; size: number }> {
  const slot = await createGroupPhotoUploadAction(groupId, { mimeType: file.type, size: file.size })
  if ('error' in slot) return { error: slot.error }

  const { error } = await createClient()
    .storage.from('group-photos')
    .uploadToSignedUrl(slot.path, slot.token, file, { contentType: file.type })
  if (error) return { error: 'Erro ao enviar foto. Tente novamente.' }

  const saved = await confirmGroupPhotoUploadAction(groupId, slot.path)
  return 'error' in saved ? { error: saved.error } : { url: saved.url, size: saved.size }
}

export function GroupGallery({ groupId, photos: initial, canUpload, maxPhotos }: Props) {
  const [photos, setPhotos] = useState(initial)
  const [uploading, setUploading] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const lightboxPhoto = lightboxIndex !== null ? photos[lightboxIndex] : null
  const full = photos.length >= maxPhotos

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''

    setUploading(true)
    try {
      const compressed = await compressImage(file)
      const result = await uploadPhoto(compressed, groupId)
      if ('error' in result) {
        toast.error(result.error)
      } else {
        toast.success('Foto enviada!')
        setPhotos((prev) => [
          {
            id: Date.now().toString(),
            storage_path: result.url,
            file_size: result.size,
            created_at: new Date().toISOString(),
            profiles: null,
          },
          ...prev,
        ])
      }
    } catch {
      toast.error('Erro ao enviar foto. Tente novamente.')
    } finally {
      setUploading(false)
    }
  }

  async function handleDelete(photoId: string) {
    setDeletingId(photoId)
    const result = await deleteGroupPhotoAction(groupId, photoId)
    setDeletingId(null)
    if ('error' in result) {
      toast.error(result.error)
    } else {
      setPhotos((prev) => prev.filter((p) => p.id !== photoId))
      if (lightboxIndex !== null) setLightboxIndex(null)
    }
  }

  if (photos.length === 0 && !canUpload) return null

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Fotos</h3>
        <span className="text-[11px] text-white/30">{photos.length}/{maxPhotos}</span>
      </div>

      {canUpload && (
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleUpload}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading || full}
            className="flex items-center gap-2 text-sm font-medium text-primary hover:text-primary/80 transition-colors disabled:opacity-40"
          >
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
            {uploading ? 'Enviando...' : full ? `Limite de ${maxPhotos} fotos atingido` : 'Adicionar foto'}
          </button>
        </div>
      )}

      {photos.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-8 text-white/20">
          <ImageOff className="size-8" />
          <p className="text-sm">Nenhuma foto ainda.</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          {photos.map((photo, idx) => (
            <div key={photo.id} className="relative group aspect-square rounded-xl overflow-hidden bg-white/5">
              <img
                src={photo.storage_path}
                alt=""
                className="w-full h-full object-cover cursor-pointer"
                onClick={() => setLightboxIndex(idx)}
              />
              {canUpload && (
                <button
                  onClick={() => handleDelete(photo.id)}
                  disabled={deletingId === photo.id}
                  className="absolute top-1 right-1 size-5 rounded-full bg-black/70 flex items-center justify-center text-white/60 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  {deletingId === photo.id ? (
                    <Loader2 className="size-2.5 animate-spin" />
                  ) : (
                    <X className="size-2.5" />
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {lightboxPhoto && lightboxIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col" onClick={() => setLightboxIndex(null)}>
          <div className="flex items-center justify-between px-4 py-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              {lightboxPhoto.profiles && (
                <>
                  <UserAvatar
                    name={lightboxPhoto.profiles.full_name ?? lightboxPhoto.profiles.username ?? '?'}
                    avatarUrl={lightboxPhoto.profiles.avatar_url ?? null}
                    size="xs"
                  />
                  <p className="text-[11px] font-semibold text-white/80">
                    {lightboxPhoto.profiles.full_name ?? lightboxPhoto.profiles.username}
                  </p>
                </>
              )}
            </div>
            <button
              onClick={() => setLightboxIndex(null)}
              className="size-8 rounded-xl bg-white/10 flex items-center justify-center text-white/60 hover:text-white transition-colors"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center px-4" onClick={(e) => e.stopPropagation()}>
            <img src={lightboxPhoto.storage_path} alt="" className="max-w-full max-h-full rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  )
}
