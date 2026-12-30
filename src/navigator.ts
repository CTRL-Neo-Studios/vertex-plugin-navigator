import {isImage} from '@type32/vertex-plugin/files'
import {computed, nextTick, onScopeDispose, ref, shallowReactive, shallowRef, watch} from 'vue'
import {
    chosenOf, DEFAULT_SORT, folderCounts, groupItems, isNote, keyOf, listFor, matches, parentOf, propertyTree, sortItems, tagTree,
    toggled, type Chosen, type Item, type Look,
} from './model'
import type {State} from './state'

export type Navigator = ReturnType<typeof useNavigator>

const ROOT: Chosen = {kind: 'folder', path: ''}
const mac = /Mac|iPhone|iPad/.test(navigator.platform)
/** Cmd on a Mac, Ctrl elsewhere: what toggles a row in a selection. */
export const toggleKey = (event: MouseEvent | KeyboardEvent) => (mac ? event.metaKey : event.ctrlKey)

// No mounted views or observers survive collapse. The panel and the tab remember independent places.
type Place = {chosen: Chosen, folderId?: string, pane: 'nav' | 'list', query: string, selected: Set<string>, anchor?: string, top: number, treeTop: number, limit: number}
const places = new WeakMap<State, Map<string, Place>>()

/** One navigator's own state (a pane's, or a tab's): what it has chosen, what that lists, its selection and drops. */
export function useNavigator(state: State, placement: string) {
    const {session, ctx, t} = state
    const config = computed(() => ctx.config.value)
    const items = computed<Item[]>(() => session.index.files())

    if (!places.has(state)) places.set(state, new Map())
    const views = places.get(state)!
    const place = views.get(placement)
    const folderPath = place?.folderId && session.index.byUuid(place.folderId)?.relativePath
    const saved = folderPath ? {kind: 'folder' as const, path: folderPath} : place?.chosen ?? chosenOf(state.device.value.chosen ?? '')
    const chosen = shallowRef<Chosen>(saved ?? ROOT)
    /** Which pane shows while there's room for one. */
    const pane = ref<'nav' | 'list'>(place?.pane ?? (saved ? 'list' : 'nav'))
    const key = computed(() => keyOf(chosen.value))
    const query = ref(place?.query ?? '')
    const position = shallowReactive({top: place?.top ?? 0, treeTop: place?.treeTop ?? 0, limit: place?.limit ?? 100, anchor: place?.anchor})
    const wanted = shallowRef(place?.selected ?? new Set<string>())
    onScopeDispose(() => {
        const folderId = chosen.value.kind === 'folder' ? state.fileOf(chosen.value.path)?.uuid : undefined
        views.set(placement, {chosen: chosen.value, folderId, pane: pane.value, query: query.value, selected: wanted.value, ...position})
    })
    function choose(next: Chosen) {
        if (key.value !== keyOf(next)) {
            query.value = ''
            wanted.value = new Set()
            position.top = 0
            position.anchor = undefined
            position.limit = 100
        }
        chosen.value = next
        pane.value = 'list'
        void state.updateDevice(() => ({chosen: keyOf(next)}))
    }
    onScopeDispose(state.onMoved(moves => {
        const moved = moves.key(key.value)
        if (moved !== key.value) chosen.value = chosenOf(moved) ?? ROOT
    }))
    watch(state.request, asked => asked && choose(asked.chosen))
    // A chosen folder that's gone (deleted, or the vault changed under it) gives way to the workspace.
    watch(() => chosen.value.kind === 'folder' && chosen.value.path !== '' && !state.fileOf(chosen.value.path)?.isFolder, gone => {
        if (!gone) return
        const previous = pane.value
        choose(ROOT)
        pane.value = previous
    }, {immediate: true})

    const counts = computed(() => folderCounts(items.value, config.value.notesOnly))
    const tags = computed(() => tagTree(items.value))
    const properties = computed(() => propertyTree(items.value))
    const isDeep = (folderKey: string) => state.vault.value.deep.includes(folderKey)
    /** How many files a folder's row says it has: what its list would show. */
    const folderCount = (path: string) => (isDeep(keyOf({kind: 'folder', path})) ? counts.value.deep : counts.value.direct).get(path) ?? 0

    const deep = computed(() => chosen.value.kind === 'folder' && isDeep(key.value))
    const sort = computed(() => state.vault.value.sort[key.value] ?? DEFAULT_SORT)
    const listed = computed(() => {
        const all = listFor(items.value, chosen.value, {deep: deep.value, notesOnly: config.value.notesOnly})
        const words = query.value.trim()
        return sortItems(words ? all.filter(item => matches(item, words)) : all, sort.value)
    })
    // ponytail: "today" is when the list was last worked out; a list left open over midnight regroups on its next change.
    const groups = computed(() => groupItems(listed.value, sort.value, new Set(state.vault.value.pinned), new Date(), config.value.groupByDate))

    const workspaceName = computed(() => state.root.slice(state.root.lastIndexOf('/') + 1))
    const look = (lookKey: string): Look => state.vault.value.looks[lookKey] ?? {}
    function nameOf(c: Chosen): string {
        if (c.kind === 'folder') return c.path ? c.path.slice(c.path.lastIndexOf('/') + 1) : workspaceName.value
        if (c.kind === 'tag') return c.tag ? c.tag.slice(c.tag.lastIndexOf('/') + 1) : t('untagged')
        return c.value === undefined ? c.key : `${c.key}: ${c.value}`
    }
    const iconOf = (c: Chosen): string => look(keyOf(c)).icon
        ?? (c.kind === 'folder' ? (c.path ? 'i-lucide-folder' : 'i-lucide-library-big') : c.kind === 'tag' ? 'i-lucide-tag' : c.value === undefined ? 'i-lucide-braces' : 'i-lucide-equal')
    /** A file's icon: the navigator's, its own `icon` property, its file type's, or a note's or file's plain one. */
    function fileIcon(item: Item): string {
        const own = item.properties.icon
        return look(`file:${item.relativePath}`).icon ?? (typeof own === 'string' && own ? own : undefined)
            ?? session.files.iconFor(item.fileName) ?? (isNote(item) ? 'i-lucide-file-text' : isImage(item.fileExt.toLowerCase()) ? 'i-lucide-image' : 'i-lucide-file')
    }
    /**
     * What a row shows as its picture: an image file itself, or the first image of the workspace a note embeds.
     * ponytail: the webview scales the whole image down; thumbnails made and kept by the kernel if big photos stutter.
     */
    function thumbnail(item: Item): string | undefined {
        if (!config.value.showThumbnails) return undefined
        if (isImage(item.fileExt.toLowerCase())) return session.files.assetUrl(item.fullPath)
        for (const embed of item.meta.embeds) {
            const target = embed.link.split('#')[0]!
            if (!isImage(target.slice(target.lastIndexOf('.') + 1).toLowerCase())) continue
            const file = session.index.resolveLink(target)
            if (file) return session.files.assetUrl(file.fullPath)
        }
        return undefined
    }

    const folded = (id: string) => state.device.value.folded.includes(id)
    const toggleFold = (id: string) => void state.updateDevice(data => ({folded: toggled(data.folded, id)}))
    const opened = (id: string) => state.device.value.open.includes(id)
    const toggleOpen = (id: string, on?: boolean) => void state.updateDevice(data => ({open: toggled(data.open, id, on)}))

    // Removed/moved rows stay out of actions. Undo can bring the same uuids back.
    const visible = computed(() => {
        const ids = new Set<string>()
        for (const group of groups.value) {
            if (folded(`group:${group.id}`)) continue
            for (const item of group.items) ids.add(item.uuid)
        }
        return ids
    })
    const selected = computed({
        get: () => wanted.value.size ? new Set([...wanted.value].filter(id => visible.value.has(id))) : wanted.value,
        set(ids: Set<string>) { wanted.value = ids },
    })
    /** Where New and Paste go: the chosen folder, or the top level under a tag or a property. */
    const folder = computed(() => (chosen.value.kind === 'folder' ? chosen.value.path : ''))
    const newItems = computed(() => session.files.newItems(folder.value))

    // Drops, as in Files: on a folder, into it (rows move; the system's files are copied in); on a tag, the notes get it.
    const dropAt = shallowRef<string>()
    const mode = shallowRef<'none' | 'copy' | 'move' | 'tag'>()
    const dropLabel = computed(() => {
        const target = chosenOf(dropAt.value ?? '')
        if (mode.value === 'none' || !target) return ctx.i18n.t('app.editor.ui.filetree.dropRefused')
        if (target.kind === 'tag') return `+ #${target.tag}`
        return ctx.i18n.t(mode.value === 'copy' ? 'app.editor.ui.filetree.dropCopy' : 'app.editor.ui.filetree.dropMove', {folder: nameOf(target)})
    })
    function endDrag() {
        dropAt.value = undefined
        mode.value = undefined
    }
    window.addEventListener('dragend', endDrag)
    onScopeDispose(() => window.removeEventListener('dragend', endDrag))
    function dragStart(event: DragEvent, uuids: string[], grab: Element | null) {
        session.files.drag.start(event, uuids, grab, endDrag)
    }
    function destination(event: DragEvent, target?: Chosen) {
        if (!session.files.drag.carries(event.dataTransfer)) return
        if (!target || target.kind === 'property') return 'none'
        const refs = session.files.drag.rows(event.dataTransfer)
        if (target.kind === 'tag') return target.tag && refs?.some(ref => {
            const file = state.fileOf(ref)
            return file && isNote(file)
        }) ? 'tag' : 'none'
        if (refs?.some(ref => ref.endsWith('/') && `${target.path}/`.startsWith(ref))) return 'none'
        if (!refs || event.altKey || (!mac && event.ctrlKey)) return 'copy'
        return refs.every(ref => parentOf(ref.replace(/\/$/, '')) === target.path) ? 'none' : 'move'
    }
    function dragOver(event: DragEvent, target?: Chosen) {
        const effect = destination(event, target)
        if (!effect) return
        mode.value = effect
        dropAt.value = effect !== 'none' && target ? keyOf(target) : undefined
        event.preventDefault()
        // A native move uses a copy-only transport. The label names the actual operation.
        if (event.dataTransfer) event.dataTransfer.dropEffect = effect === 'none' ? 'none' : effect === 'move' && !event.dataTransfer.types.includes('Files') ? 'move' : 'copy'
    }
    async function drop(event: DragEvent, target?: Chosen) {
        const effect = destination(event, target)
        endDrag()
        if (!effect) return
        event.preventDefault()
        if (!target || effect === 'none') return
        try {
            if (target.kind === 'tag') {
                const rows = session.files.drag.rows(event.dataTransfer) ?? []
                await state.addTag(rows.flatMap(path => state.fileOf(path)?.uuid ?? []), target.tag)
            } else if (target.kind === 'folder') {
                const ids = await session.files.importDrop(event.dataTransfer!, target.path, {copy: effect === 'copy'})
                if (!ids.length || key.value !== keyOf(target)) return
                selected.value = new Set(ids)
                position.anchor = ids[0]
                await nextTick()
                list.value?.querySelector(`[data-id="${CSS.escape(ids[0]!)}"]`)?.scrollIntoView({block: 'nearest'})
            }
        } catch (error) {
            state.report(error)
        }
    }

    const list = shallowRef<HTMLElement>()
    return {
        state, session, t, config, items, chosen, key, pane, query, choose, counts, tags, properties, folderCount, deep, sort, listed, groups,
        workspaceName, look, nameOf, iconOf, fileIcon, thumbnail, folded, toggleFold, opened, toggleOpen, selected, folder, newItems,
        position, list, mode, dropLabel, dropAt, dragStart, dragOver, endDrag, drop,
    }
}
