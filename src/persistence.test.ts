import {expect, test} from 'bun:test'
import type {Store} from '@type32/vertex-plugin'
import {movesOf} from './model'
import {navigatorData} from './persistence'

/** A yield between reading and comparing forces concurrent windows to replay against the winning value. */
class Document implements Store<unknown> {
    listeners = new Set<(raw: unknown) => void>()
    writes = 0
    locked = false
    readOnly = false
    constructor(public value?: unknown) {}
    async get() {
        if (this.locked) throw Error('locked')
        return this.value
    }
    async set(value: unknown) {
        if (this.readOnly) throw Error('read only')
        this.value = value
        this.writes++
        for (const fn of this.listeners) fn(value)
    }
    async update(change: (raw: unknown) => unknown, options?: {signal?: AbortSignal}) {
        for (;;) {
            const revision = this.writes
            const previous = await this.get()
            const next = change(previous)
            options?.signal?.throwIfAborted()
            if (revision !== this.writes) continue
            if (next === undefined) return {changed: false, previous, value: previous}
            await this.set(next)
            return {changed: true, previous, value: next}
        }
    }
    onChange(fn: (raw: unknown) => void) {
        this.listeners.add(fn)
        return () => this.listeners.delete(fn)
    }
}

function open(global: Document, workspace: Document, root = '/a') {
    const owner = new AbortController()
    const errors: string[] = []
    const tasks: unknown[] = []
    const state = navigatorData({global, workspace}, root, {
        signal: owner.signal,
        onDispose(fn) { owner.signal.addEventListener('abort', fn, {once: true}) },
        task(fn) { if (!owner.signal.aborted) tasks.push(fn(owner.signal)) },
    }, error => errors.push(String(error)))
    return {...state, errors, close: () => owner.abort(), drain: () => Promise.all(tasks)}
}

test('device changes merge across roots and within one root, keeping other records and private fields', async () => {
    const global = new Document({'/a': {recent: ['Old.md'], future: 5}, '/b': {open: ['tag:b']}, '/c': {custom: true}})
    const a = open(global, new Document()), another = open(global, new Document()), b = open(global, new Document(), '/b')
    await Promise.all([a.ready, another.ready, b.ready])
    await Promise.all([
        a.updateDevice(data => ({recent: ['New.md', ...data.recent]})),
        b.updateDevice(() => ({chosen: 'folder:Books'})),
        another.updateDevice(data => ({folded: [...data.folded, 'tags']})),
    ])
    expect(global.value).toMatchObject({
        '/a': {recent: ['New.md', 'Old.md'], folded: ['tags'], future: 5},
        '/b': {open: ['tag:b'], chosen: 'folder:Books'}, '/c': {custom: true},
    })
    expect(a.device.value.folded).toEqual(['tags'])
    expect(another.device.value.recent).toEqual(['New.md', 'Old.md'])
    expect(b.device.value.recent).toEqual([])
})

test('pins, appearance, sort and moves keep concurrent edits and unknown workspace fields', async () => {
    const key = 'folder:One'
    const workspace = new Document({future: true, looks: {[key]: {badge: 'new'}}, sort: {[key]: {numeric: true}}})
    const global = new Document({'/a': {recent: ['One/x.md']}})
    const a = open(global, workspace), b = open(global, workspace)
    await Promise.all([a.ready, b.ready])
    await Promise.all([a.pin(['One/x.md'], true), b.pin(['y.md'], true)])
    await Promise.all([a.setLook(key, {color: 'red'}), b.setLook(key, {icon: 'star'})])
    await Promise.all([a.setSort(key, {by: 'name'}), b.setSort(key, {descending: false})])
    await Promise.all([a.shortcut(key, true), b.setDeep(key, true)])
    await a.rename(movesOf([{type: 'rename', oldPath: 'One', path: 'Two'}])!)
    expect(workspace.value).toEqual({
        future: true, pinned: ['Two/x.md', 'y.md'], shortcuts: ['folder:Two'], deep: ['folder:Two'],
        looks: {'folder:Two': {badge: 'new', color: 'red', icon: 'star'}},
        sort: {'folder:Two': {numeric: true, by: 'name', descending: false}},
    })
    expect(b.vault.value.looks['folder:Two']).toEqual({color: 'red', icon: 'star'})
    expect(b.device.value.recent).toEqual(['Two/x.md'])
    await b.setLook('folder:Two', {color: undefined, icon: undefined})
    expect(workspace.value).toMatchObject({looks: {'folder:Two': {badge: 'new'}}})
    expect(a.vault.value.looks['folder:Two']).toBeUndefined()
})

test('locked initial reads cannot authorize writes from defaults; a later action reads the saved state', async () => {
    const global = new Document({'/a': {open: ['tag:kept']}}), workspace = new Document({pinned: ['Saved.md']})
    global.locked = workspace.locked = true
    const state = open(global, workspace)
    await state.ready
    await Promise.all([state.pin(['Lost.md'], true), state.updateDevice(() => ({chosen: 'folder:Lost'}))])
    expect(state.errors).toEqual(Array(4).fill('Error: locked'))
    expect(global.writes + workspace.writes).toBe(0)
    global.locked = workspace.locked = false
    await Promise.all([state.pin(['Next.md'], true), state.updateDevice(() => ({chosen: 'folder:Next'}))])
    expect(state.vault.value.pinned).toEqual(['Saved.md', 'Next.md'])
    expect(state.device.value).toMatchObject({open: ['tag:kept'], chosen: 'folder:Next'})
})

test('failed writes never reach the display or leak into the next successful change', async () => {
    const global = new Document({'/a': {folded: ['tags']}}), workspace = new Document({pinned: ['Saved.md']})
    const state = open(global, workspace)
    await state.ready
    global.readOnly = workspace.readOnly = true
    await Promise.all([state.pin(['Lost.md'], true), state.updateDevice(() => ({folded: []}))])
    expect(state.errors).toEqual(['Error: read only', 'Error: read only'])
    expect(state.vault.value.pinned).toEqual(['Saved.md'])
    expect(state.device.value.folded).toEqual(['tags'])
    global.readOnly = workspace.readOnly = false
    await Promise.all([state.shortcut('tag:music'), state.updateDevice(() => ({chosen: 'tag:music'}))])
    expect(workspace.value).toMatchObject({pinned: ['Saved.md'], shortcuts: ['tag:music']})
    expect(global.value).toMatchObject({'/a': {folded: ['tags'], chosen: 'tag:music'}})
})

test('a newer notification beats a late initial read and a delayed write response', async () => {
    const initial = Promise.withResolvers<void>(), committed = Promise.withResolvers<void>(), response = Promise.withResolvers<void>()
    const workspace = new Document()
    const get = workspace.get.bind(workspace)
    workspace.get = async () => { const value = await get(); await initial.promise; return value }
    const state = open(new Document(), workspace)
    await workspace.set({pinned: ['New.md']})
    initial.resolve()
    await state.ready
    expect(state.vault.value.pinned).toEqual(['New.md'])
    const update = workspace.update.bind(workspace)
    workspace.update = async (...args) => {
        const result = await update(...args)
        committed.resolve()
        await response.promise
        return result
    }
    const writing = state.pin(['Local.md'], true)
    await committed.promise
    await workspace.set({pinned: ['Latest.md']})
    response.resolve()
    await writing
    expect(state.vault.value.pinned).toEqual(['Latest.md'])
})

test('closing during a read cancels in-flight and queued edits; reopening has only its own listeners', async () => {
    const workspace = new Document(), global = new Document()
    const reading = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>()
    const old = open(global, workspace)
    await old.ready
    const get = workspace.get.bind(workspace)
    workspace.get = async () => { reading.resolve(); await resume.promise; return get() }
    const writing = old.pin(['Old.md'], true)
    const queued = old.shortcut('tag:old')
    await reading.promise
    old.close()
    workspace.get = get
    const fresh = open(global, workspace)
    await fresh.pin(['Fresh.md'], true)
    resume.resolve()
    await Promise.all([writing, queued, old.drain()])
    expect(workspace.listeners.size).toBe(1)
    expect(global.listeners.size).toBe(1)
    expect(workspace.value).toMatchObject({pinned: ['Fresh.md'], shortcuts: []})
    expect(old.vault.value.pinned).toEqual([])
    expect(old.errors).toEqual([])
})
