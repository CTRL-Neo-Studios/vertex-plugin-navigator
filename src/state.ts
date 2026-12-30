import {useOverlay, useToast} from '@nuxt/ui/composables'
import type {ActiveWorkspaceFileIndex, DocumentSnapshot, PluginContext, PluginLifetime, PluginMenuItem, SessionContext} from '@type32/vertex-plugin'
import {obsidianYaml, parseNoteMeta, retag, setFrontmatterProperty} from '@type32/vertex-plugin/vault'
import {reactive, shallowRef, watch} from 'vue'
import LookModal from './LookModal.vue'
import {isNote, keyOf, movesOf, previewOf, pushRecent, withoutExt, type Chosen, type Item, type Look, type Moves} from './model'
import {navigatorData} from './persistence'
import {tagWriter} from './tags'

const tagEdit = tagWriter({obsidianYaml, retag, setFrontmatterProperty})

/** The manifest's settings (`config.schema`). */
export interface Config {
    notesOnly: boolean
    previewLines: number
    showTags: boolean
    showDates: boolean
    showThumbnails: boolean
    groupByDate: boolean
    recentCount: number
    dualPaneWidth: number
}

/** More recent files than any setting shows, so raising it has them. */
const RECENT_KEPT = 30

export type State = ReturnType<typeof createState>
/** The window's state once its data is read: what every navigator in the window (a pane's, a tab's) draws from. */
export const current = shallowRef<State>()

/** The navigator's state in a session: its data in the vault and on this device, and what changes them. */
export function createState(ctx: PluginContext<Config>, session: SessionContext, lifetime: PluginLifetime) {
    const root = session.session.rootPath ?? ''
    const t = (key: string, params?: Record<string, unknown>) => ctx.i18n.t(`plugins.navigator.${key}`, params)
    const toast = useToast()
    const report = (error: unknown) => {
        if (!lifetime.signal.aborted) toast.add({title: t('failed'), description: String(error), color: 'error', icon: 'i-lucide-circle-x'})
    }
    const fileOf = (path: string) => session.index.byPath(path ? `${root}/${path}` : root)

    const {ready, rename, ...saved} = navigatorData(ctx.data, root, lifetime, report)
    const {vault, updateDevice, pin, shortcut, setLook} = saved

    // Recent files: the shown tab's file, as tabs change.
    watch(() => session.tabs.active(), id => {
        const file = id ? session.index.byUuid(id) : undefined
        if (!file || file.isFolder) return
        const path = file.relativePath
        void updateDevice(data => (data.recent[0] === path ? {} : {recent: pushRecent(data.recent, path, RECENT_KEPT)}))
    }, {immediate: true})

    const moved = new Set<(moves: Moves) => void>()
    const onMoved = (fn: (moves: Moves) => void) => {
        moved.add(fn)
        return () => void moved.delete(fn)
    }
    session.index.onChange(changes => {
        const moves = movesOf(changes)
        if (!moves) return
        lifetime.task(() => rename(moves))
        for (const fn of moved) fn(moves)
    })

    // Previews, read for the rows drawn and kept until the note changes.
    const previews = reactive(new Map<string, { at: number, text: string }>())
    const reading = new Set<string>()
    function preview(item: Item): string {
        const path = item.relativePath, at = item.modifiedTime.getTime(), had = previews.get(path)
        if (had?.at !== at && !reading.has(path)) {
            reading.add(path)
            lifetime.task(async signal => {
                const text = await session.files.vault().read(path).catch(() => '')
                reading.delete(path)
                if (!signal.aborted) previews.set(path, {at, text: previewOf(text)})
            })
        }
        return had?.text ?? ''
    }

    const overlay = useOverlay()
    /** The colour and icon of a folder, a tag or a file, in a dialog; each change is kept as it's made. */
    function editLook(key: string, name: string) {
        lifetime.task(async signal => {
            const modal = overlay.create(LookModal, {destroyOnClose: true})
            const close = () => modal.close()
            signal.addEventListener('abort', close, {once: true})
            try {
                await modal.open({name, look: vault.value.looks[key] ?? {}, t, onChange: (look: Look) => void setLook(key, look)})
            } finally {
                signal.removeEventListener('abort', close)
            }
        })
    }

    /** A single live note uses editor undo; other changes share a Files undo step. */
    async function addTag(uuids: string[], tag: string) {
        const edits: {snapshot: DocumentSnapshot, text: string}[] = []
        for (const uuid of uuids) {
            const file = session.index.byUuid(uuid)
            if (!file || !isNote(file)) continue
            const snapshot = await session.documents.read(uuid)
            if (snapshot.text.includes('#') && parseNoteMeta(snapshot.text, {}).tags.some(t => t.slice(1).toLowerCase() === tag)) continue
            const edit = tagEdit(snapshot, tag)
            if (edit) edits.push(edit)
        }
        if (edits.length) await session.documents.apply(edits, t('tagged', {tag, count: edits.length}))
    }

    const shortcutItem = (key: string): PluginMenuItem => vault.value.shortcuts.includes(key)
        ? {label: t('menu.removeShortcut'), icon: 'i-lucide-star-off', onSelect: () => shortcut(key, false)}
        : {label: t('menu.addShortcut'), icon: 'i-lucide-star', onSelect: () => shortcut(key, true)}
    const lookItem = (key: string, name: string): PluginMenuItem => ({label: t('menu.look'), icon: 'i-lucide-palette', onSelect: () => editLook(key, name)})

    /** The navigator's items in the kernel's file menu (so Files' menu has them too): pins, shortcuts, the look. */
    function fileMenu(files: ActiveWorkspaceFileIndex[]): PluginMenuItem[] {
        const items: PluginMenuItem[] = []
        const paths = files.filter(f => !f.isFolder).map(f => f.relativePath)
        if (paths.length && paths.length === files.length) {
            const pinned = paths.every(path => vault.value.pinned.includes(path))
            items.push({label: t(pinned ? 'menu.unpin' : 'menu.pin'), icon: pinned ? 'i-lucide-pin-off' : 'i-lucide-pin', onSelect: () => pin(paths, !pinned)})
        }
        const [only] = files
        if (only && files.length === 1) {
            const key = only.isFolder ? keyOf({kind: 'folder', path: only.relativePath}) : `file:${only.relativePath}`
            items.push(shortcutItem(key), lookItem(key, only.isFolder ? only.fileName : withoutExt(only.fileName)))
        }
        return items
    }

    /** The menu of a tag or a property, which the kernel's file menu knows nothing of. */
    const chosenMenu = (chosen: Chosen, name: string): PluginMenuItem[] =>
        [shortcutItem(keyOf(chosen)), ...(chosen.kind === 'tag' && chosen.tag ? [lookItem(keyOf(chosen), name)] : [])]

    /** A choice to show, asked for from outside the views (a command). */
    const request = shallowRef<{ chosen: Chosen }>()

    const state = {
        instance: Symbol(), ctx, session, root, t, report, fileOf, ...saved, onMoved, preview, editLook,
        addTag, fileMenu, chosenMenu, request,
    }
    lifetime.onDispose(() => {
        if (current.value === state) current.value = undefined
    })
    lifetime.task(async signal => {
        await ready
        if (!signal.aborted) current.value = state
    })
    return state
}
