import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Camera, CalendarPlus, CircleMinus, Flag, Link2, Lock, LogOut, MapPin, Settings2, Share2, ShoppingBag, Star, Users, X } from 'lucide-react-native'
import { useCallback, useState } from 'react'
import * as ImagePicker from 'expo-image-picker'
import { Image } from 'expo-image'
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { headerActions } from '@/components/header-actions'
import { EventCard, type EventCardData } from '@/components/event-card'
import { GroupAvatar, memberLabel } from '@/components/group-card'
import { Badge, Button, Card, Screen } from '@/components/ui'
import { useSession } from '@/ctx'
import { decideGroupRequest, deleteGroupPhoto, joinGroup, leaveGroup, runAction, uploadGroupPhoto } from '@/lib/api'
import { useHeaderInset } from '@/lib/header'
import { shareLink } from '@/lib/share'
import { supabase } from '@/lib/supabase'
import { colors, fonts } from '@/lib/theme'

const MAX_GROUP_PHOTOS = 5

type GroupDetail = {
  id: string
  name: string
  slug: string | null
  description: string | null
  city: string | null
  category: string | null
  visibility: string
  avatar_url: string | null
  member_count: number
  invite_token: string | null
}

type ReputationIndicator = 'positive' | 'negative' | null

type Member = { user_id: string; role: string; profiles: { full_name: string; username: string } | null }
type JoinRequest = { id: string; name: string; username: string | null }
type Photo = { id: string; storage_path: string }

// Pedidos de entrada pendentes, com o nome de quem pediu. Só o dono os enxerga.
async function fetchRequests(groupId: string): Promise<JoinRequest[]> {
  const { data: requests } = await supabase
    .from('group_join_requests')
    .select('id, user_id')
    .eq('group_id', groupId)
    .eq('status', 'PENDING')
    .order('created_at')

  if (!requests?.length) return []

  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, full_name, username')
    .in(
      'id',
      requests.map((request) => request.user_id)
    )

  return requests.map((request) => {
    const profile = profiles?.find((p) => p.id === request.user_id)
    return { id: request.id, name: profile?.full_name ?? 'Alguém', username: profile?.username ?? null }
  })
}

async function fetchGroup(groupId: string, userId: string) {
  const [{ data: group }, { data: membership }, { data: members }, { data: events }, { data: past }, { data: photos }] =
    await Promise.all([
      supabase
        .from('groups')
        .select('id, name, slug, description, city, category, visibility, avatar_url, member_count, invite_token')
        .eq('id', groupId)
        .maybeSingle(),
      supabase.from('group_members').select('role').eq('group_id', groupId).eq('user_id', userId).maybeSingle(),
      supabase
        .from('group_members')
        .select('user_id, role, profiles(full_name, username)')
        .eq('group_id', groupId)
        .limit(200),
      supabase
        .from('events')
        .select('id, title, starts_at, city, price, capacity, confirmed_count, visibility')
        .eq('group_id', groupId)
        .in('status', ['OPEN', 'PENDING', 'CONFIRMED'])
        .gte('starts_at', new Date().toISOString())
        .order('starts_at')
        .limit(50),
      supabase
        .from('events')
        .select('id, title, starts_at, city, price, capacity, confirmed_count, visibility')
        .eq('group_id', groupId)
        .eq('status', 'COMPLETED')
        .order('starts_at', { ascending: false })
        .limit(5),
      supabase
        .from('group_photos')
        .select('id, storage_path')
        .eq('group_id', groupId)
        .order('created_at', { ascending: false }),
    ])

  const role = membership?.role ?? null
  const isManager = role === 'OWNER' || role === 'MANAGER'
  const indicatorsResult = isManager ? await runAction<Record<string, ReputationIndicator>>('groupReputationIndicators', groupId) : null
  return {
    group: group as GroupDetail | null,
    role,
    members: ((members ?? []) as Member[]).sort((a, b) => {
      const nameA = a.profiles?.full_name ?? a.profiles?.username ?? 'Usuário'
      const nameB = b.profiles?.full_name ?? b.profiles?.username ?? 'Usuário'
      return nameA.localeCompare(nameB, 'pt-BR', { sensitivity: 'base' })
    }),
    events: (events ?? []).map((event) => ({ ...event, groups: null })) as EventCardData[],
    past: (past ?? []).map((event) => ({ ...event, groups: null })) as EventCardData[],
    requests: role === 'OWNER' ? await fetchRequests(groupId) : [],
    reputationIndicators: indicatorsResult && 'ok' in indicatorsResult ? indicatorsResult.ok : null,
    photos: (photos ?? []) as Photo[],
  }
}

type Loaded = Awaited<ReturnType<typeof fetchGroup>>

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { session } = useSession()
  const headerInset = useHeaderInset()
  const userId = session!.user.id

  const [data, setData] = useState<Loaded | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  // Pedido de entrada que está sendo aprovado ou recusado
  const [deciding, setDeciding] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null)
  const [viewerPhoto, setViewerPhoto] = useState<string | null>(null)

  // Recarrega também ao voltar da página de um evento do grupo
  useFocusEffect(
    useCallback(() => {
      let active = true
      fetchGroup(id, userId).then((result) => {
        if (active) setData(result)
      })
      return () => {
        active = false
      }
    }, [id, userId])
  )

  async function reload() {
    setData(await fetchGroup(id, userId))
  }

  async function handleJoin() {
    setBusy(true)
    setMessage(null)
    const joined = await joinGroup(id)
    if ('error' in joined) setMessage(joined.error)
    await reload()
    setBusy(false)
  }

  function confirmLeave() {
    Alert.alert('Sair do grupo?', 'Você deixa de ver os eventos privados deste grupo.', [
      { text: 'Ficar', style: 'cancel' },
      { text: 'Sim, sair', style: 'destructive', onPress: handleLeave },
    ])
  }

  async function handleLeave() {
    setBusy(true)
    setMessage(null)
    const left = await leaveGroup(id)
    if ('error' in left) {
      setMessage(left.error)
      setBusy(false)
      return
    }
    // Um grupo privado deixa de existir para quem saiu
    router.back()
  }

  async function handleDecision(requestId: string, decision: 'APPROVED' | 'REJECTED') {
    setDeciding(requestId)
    setMessage(null)
    const decided = await decideGroupRequest(requestId, decision)
    if ('error' in decided) setMessage(decided.error)
    await reload()
    setDeciding(null)
  }

  async function handleAddPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      base64: true,
    })
    if (picked.canceled) return
    const asset = picked.assets[0]
    if (!asset.base64) return
    setUploadingPhoto(true)
    const result = await uploadGroupPhoto(id, { base64: asset.base64, mimeType: asset.mimeType ?? 'image/jpeg' })
    setUploadingPhoto(false)
    if ('error' in result) {
      Alert.alert('Erro ao enviar foto', result.error)
      return
    }
    await reload()
  }

  function confirmDeletePhoto(photoId: string) {
    Alert.alert('Remover foto?', undefined, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Remover', style: 'destructive', onPress: () => handleDeletePhoto(photoId) },
    ])
  }

  async function handleDeletePhoto(photoId: string) {
    setDeletingPhotoId(photoId)
    const result = await deleteGroupPhoto(id, photoId)
    setDeletingPhotoId(null)
    if ('error' in result) {
      Alert.alert('Erro ao remover foto', result.error)
      return
    }
    await reload()
  }

  if (data === undefined) {
    return (
      <Screen>
        <Stack.Screen options={{ title: '' }} />
        <ActivityIndicator style={styles.centered} color={colors.primary} />
      </Screen>
    )
  }

  const { group, role, members, events, past, requests, reputationIndicators, photos } = data

  if (group === null) {
    return (
      <Screen>
        <Stack.Screen options={{ title: '' }} />
        <Text style={styles.notFound}>Grupo não encontrado.</Text>
      </Screen>
    )
  }

  const isOwner = role === 'OWNER'
  const isManager = role === 'OWNER' || role === 'MANAGER'
  const isPrivate = group.visibility === 'PRIVATE'

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: '',
          ...headerActions([
            ...(isOwner
              ? [
                  {
                    testID: 'group-settings',
                    label: 'Configurações do grupo',
                    icon: <Settings2 size={20} color={colors.text70} />,
                    onPress: () => router.push({ pathname: '/groups/settings/[id]', params: { id } }),
                  },
                ]
              : []),
            ...(isOwner || role === 'MANAGER'
              ? [
                  {
                    testID: 'group-reputation',
                    label: 'Avaliação de membros',
                    icon: <Star size={20} color={colors.text70} />,
                    onPress: () => router.push({ pathname: '/groups/reputation/[id]', params: { id } }),
                  },
                ]
              : []),
            {
              testID: 'share',
              label: 'Compartilhar grupo',
              icon: <Share2 size={20} color={colors.text70} />,
              onPress: () => shareLink(group.name, `/g/${group.slug ?? group.id}`),
            },
          ]),
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, { paddingTop: 16 + headerInset }]}>
        <Card style={styles.hero}>
          <View style={styles.heroRow}>
            <GroupAvatar group={group} size={64} />
            <View style={styles.heroBody}>
              <Text testID="group-name" style={styles.name}>
                {group.name}
              </Text>
              <View style={styles.badges}>
                {isPrivate && <Badge label="Privado" tone="muted" />}
                {group.category ? <Badge label={group.category} tone="primary" /> : null}
              </View>
            </View>
          </View>

          <View style={styles.meta}>
            <View style={styles.metaItem}>
              <Users size={14} color={colors.text50} />
              <Text testID="group-members-count" style={styles.metaText}>
                {memberLabel(group.member_count)}
              </Text>
            </View>
            {group.city ? (
              <View style={styles.metaItem}>
                <MapPin size={14} color={colors.text50} />
                <Text style={styles.metaText}>{group.city}</Text>
              </View>
            ) : null}
          </View>

          {group.description ? <Text style={styles.description}>{group.description}</Text> : null}

          {!role && !isPrivate && (
            <Button testID="group-join" label="Entrar no grupo" onPress={handleJoin} loading={busy} />
          )}
          {!role && isPrivate && (
            <View style={styles.inline}>
              <Lock size={14} color={colors.text50} />
              <Text style={styles.inlineText}>Grupo privado: a entrada é por convite do dono.</Text>
            </View>
          )}
          {role && !isOwner && (
            <Pressable
              testID="group-leave"
              accessibilityRole="button"
              onPress={confirmLeave}
              disabled={busy}
              hitSlop={8}
              style={styles.leave}>
              {busy ? (
                <ActivityIndicator color={colors.destructive} />
              ) : (
                <>
                  <LogOut size={15} color={colors.destructive} />
                  <Text style={styles.leaveText}>Sair do grupo</Text>
                </>
              )}
            </Pressable>
          )}
          {(isOwner || role === 'MANAGER') && (
            <Button
              testID="group-new-event"
              label="Criar evento no grupo"
              icon={<CalendarPlus size={18} color={colors.primaryForeground} />}
              onPress={() => router.push({ pathname: '/event-form', params: { mode: 'create', groupId: id } })}
            />
          )}
          {isOwner && (
            <Text testID="group-owner" style={styles.ownerNote}>
              Você é o dono deste grupo. Dados, foto, membros, gestores e comunicados ficam nas configurações (engrenagem no topo).
            </Text>
          )}
          {isOwner && isPrivate && group.invite_token ? (
            <Pressable
              testID="group-invite"
              accessibilityRole="button"
              onPress={() => shareLink(`Convite para o grupo ${group.name}`, `/grupos/entrar/${group.invite_token}`)}
              style={({ pressed }) => [styles.invite, pressed && styles.dim]}>
              <Link2 size={16} color={colors.primary} />
              <Text style={styles.inviteText}>Enviar link de convite</Text>
            </Pressable>
          ) : null}
          {message && <Text style={styles.error}>{message}</Text>}
        </Card>

        {role && (
          <Pressable
            testID="group-market"
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/groups/market/[id]', params: { id } })}
            style={({ pressed }) => [styles.market, pressed && styles.dim]}>
            <ShoppingBag size={20} color={colors.primary} />
            <View style={styles.personBody}>
              <Text style={styles.personName}>Marketplace</Text>
              <Text style={styles.personUser}>Compra, venda e troca entre membros</Text>
            </View>
          </Pressable>
        )}

        {requests.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Pedidos de entrada</Text>
            {requests.map((request, index) => (
              <Card key={request.id} style={styles.request}>
                <View style={styles.personBody}>
                  <Text style={styles.personName}>{request.name}</Text>
                  {request.username ? <Text style={styles.personUser}>@{request.username}</Text> : null}
                </View>
                {deciding === request.id ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <>
                    <Pressable
                      testID={`request-reject-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Recusar ${request.name}`}
                      onPress={() => handleDecision(request.id, 'REJECTED')}
                      disabled={deciding !== null}
                      hitSlop={8}>
                      <Text style={styles.reject}>Recusar</Text>
                    </Pressable>
                    <Pressable
                      testID={`request-approve-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Aprovar ${request.name}`}
                      onPress={() => handleDecision(request.id, 'APPROVED')}
                      disabled={deciding !== null}
                      style={styles.approve}>
                      <Text style={styles.approveText}>Aprovar</Text>
                    </Pressable>
                  </>
                )}
              </Card>
            ))}
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Próximos eventos</Text>
          {events.length === 0 ? (
            <Text testID="group-no-events" style={styles.emptyText}>
              Nenhum evento por vir neste grupo.
            </Text>
          ) : (
            events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}
              />
            ))
          )}
        </View>

        {past.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Eventos passados</Text>
            {past.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                badge={{ label: 'Concluído', tone: 'muted' }}
                onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}
              />
            ))}
          </View>
        )}

        {(photos.length > 0 || isManager) && (
          <View style={styles.section}>
            <View style={styles.photosHeader}>
              <Text style={styles.sectionLabel}>Fotos</Text>
              <Text style={styles.photosCount}>{photos.length}/{MAX_GROUP_PHOTOS}</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.photosRow}>
              {photos.map((photo) => (
                <Pressable key={photo.id} onPress={() => setViewerPhoto(photo.storage_path)} style={styles.photoTile}>
                  <Image source={{ uri: photo.storage_path }} style={styles.photoImage} contentFit="cover" />
                  {isManager && (
                    <Pressable
                      hitSlop={8}
                      disabled={deletingPhotoId === photo.id}
                      onPress={() => confirmDeletePhoto(photo.id)}
                      style={styles.photoRemove}>
                      {deletingPhotoId === photo.id ? (
                        <ActivityIndicator size="small" color={colors.card} />
                      ) : (
                        <X size={12} color={colors.card} />
                      )}
                    </Pressable>
                  )}
                </Pressable>
              ))}
              {isManager && photos.length < MAX_GROUP_PHOTOS && (
                <Pressable disabled={uploadingPhoto} onPress={handleAddPhoto} style={[styles.photoTile, styles.photoAdd]}>
                  {uploadingPhoto ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <>
                      <Camera size={20} color={colors.primary} />
                      <Text style={styles.photoAddLabel}>Adicionar</Text>
                    </>
                  )}
                </Pressable>
              )}
            </ScrollView>
          </View>
        )}

        {members.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Membros</Text>
            <Card style={styles.members}>
              {members.map((member, index) => (
                <Pressable
                  key={member.user_id}
                  accessibilityRole="button"
                  disabled={!member.profiles?.username}
                  onPress={() =>
                    router.push({ pathname: '/users/[username]', params: { username: member.profiles!.username } })
                  }
                  style={[styles.member, index > 0 && styles.memberDivider]}>
                  <View style={styles.personBody}>
                    <View style={styles.personNameRow}>
                      <Text style={styles.personName}>{member.profiles?.full_name ?? 'Membro'}</Text>
                      {reputationIndicators?.[member.user_id] && (
                        <Pressable
                          hitSlop={8}
                          onPress={() => router.push({ pathname: '/groups/reputation-member', params: { groupId: id, memberId: member.user_id } })}>
                          {reputationIndicators[member.user_id] === 'positive' ? (
                            <Star size={14} color={colors.primary} fill={colors.primary} />
                          ) : (
                            <CircleMinus size={14} color={colors.destructive} />
                          )}
                        </Pressable>
                      )}
                    </View>
                    {member.profiles?.username ? (
                      <Text style={styles.personUser}>@{member.profiles.username}</Text>
                    ) : null}
                  </View>
                  {member.role === 'OWNER' && <Badge label="Dono" tone="primary" />}
                  {member.role === 'MANAGER' && <Badge label="Gestor" tone="muted" />}
                </Pressable>
              ))}
            </Card>
          </View>
        )}
        <Pressable
          testID="report"
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/report', params: { type: 'GROUP', id, name: group.name } })}
          hitSlop={8}
          style={styles.report}>
          <Flag size={14} color={colors.text35} />
          <Text style={styles.reportText}>Denunciar grupo</Text>
        </Pressable>
      </ScrollView>

      <Modal visible={viewerPhoto !== null} transparent animationType="fade" onRequestClose={() => setViewerPhoto(null)}>
        <Pressable style={styles.viewerBackdrop} onPress={() => setViewerPhoto(null)}>
          {viewerPhoto && <Image source={{ uri: viewerPhoto }} style={styles.viewerImage} contentFit="contain" />}
        </Pressable>
      </Modal>
    </Screen>
  )
}

const styles = StyleSheet.create({
  centered: { flex: 1 },
  notFound: { fontFamily: fonts.body, color: colors.muted, textAlign: 'center', marginTop: 140, fontSize: 15 },
  content: { padding: 16, gap: 20, paddingBottom: 32 },
  hero: { padding: 18, gap: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroBody: { flex: 1, gap: 8 },
  name: { fontFamily: fonts.headingBlack, fontSize: 22, lineHeight: 27, letterSpacing: -0.4, color: colors.text },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontFamily: fonts.body, fontSize: 14, color: colors.text50 },
  description: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.foreground },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inlineText: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.text50 },
  leave: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  leaveText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.destructive },
  ownerNote: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.text50 },
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(74,222,128,0.3)',
    backgroundColor: 'rgba(74,222,128,0.08)',
  },
  inviteText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.primary },
  dim: { opacity: 0.6 },
  error: { fontFamily: fonts.body, fontSize: 14, color: colors.destructive, textAlign: 'center' },
  market: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  report: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40 },
  reportText: { fontFamily: fonts.body, fontSize: 13, color: colors.text35 },
  section: { gap: 10 },
  sectionLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: colors.text40,
  },
  emptyText: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  photosHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  photosCount: { fontFamily: fonts.body, fontSize: 11, color: colors.text40 },
  photosRow: { flexGrow: 0 },
  photoTile: {
    width: 96,
    height: 96,
    borderRadius: 14,
    overflow: 'hidden',
    marginRight: 10,
    backgroundColor: colors.card,
  },
  photoImage: { width: '100%', height: '100%' },
  photoRemove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoAdd: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  photoAddLabel: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.primary },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerImage: { width: '100%', height: '80%' },
  request: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  reject: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.text50 },
  approve: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  approveText: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.primaryForeground },
  members: { paddingHorizontal: 16 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  memberDivider: { borderTopWidth: 1, borderTopColor: colors.cardBorder },
  personBody: { flex: 1, gap: 2 },
  personNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  personName: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  personUser: { fontFamily: fonts.body, fontSize: 13, color: colors.text50 },
})
