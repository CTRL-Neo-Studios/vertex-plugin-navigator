import type {HostServices, PluginLifetime, Store} from '@type32/vertex-plugin'
import {shallowRef} from 'vue'
import {
    DEFAULT_SORT, deviceOf, record, renamed, toggled, vaultData, vaultRecord,
    type Device, type Look, type Moves, type Sort, type VaultRecord,
} from './model'

/** One window's view of the two shared documents. Only committed values reach the view. */
export function navigatorData(data: HostServices['data'], root: string, lifetime: Pick<PluginLifetime, 'signal' | 'task' | 'onDispose'>, report: (error: unknown) => void) {
    const {signal} = lifetime
    function bind(store: Store<unknown> | undefined, show: (raw: unknown) => void) {
        let version = 0
        function receive(raw: unknown) {
            if (signal.aborted) return
            version++
            show(raw)
        }
        if (store) lifetime.onDispose(store.onChange(receive))

        async function sync(change?: (raw: unknown) => unknown) {
            if (!store || signal.aborted) return
            const before = version
            try {
                const raw = change ? (await store.update(change, {signal})).value : await store.get()
                // A notification can arrive before an older read or write response.
                if (version === before) receive(raw)
            } catch (error) {
                if (!signal.aborted) report(error)
            }
        }

        // Keep this window's gestures in order. Even after a failed read, update reads afresh before writing.
        const ready = sync()
        let pending = ready
        function update(change: (raw: unknown) => unknown) {
            const work = pending.then(() => sync(change))
            pending = work
            lifetime.task(() => work)
            return work
        }
        return {ready, update}
    }

    const vault = shallowRef(vaultData(undefined))
    const portable = bind(data.workspace, raw => { vault.value = vaultData(raw) })
    const updateVault = (change: (current: VaultRecord) => VaultRecord | undefined) => portable.update(raw => {
        const next = change(vaultRecord(raw))
        if (next) return {...record(raw), ...next}
    })

    const device = shallowRef(deviceOf(undefined))
    const local = bind(data.global, raw => { device.value = deviceOf(record(raw)[root]) })
    const updateDevice = (change: (current: Device) => Partial<Device>) => local.update(raw => {
        const devices = record(raw)
        const current = deviceOf(devices[root])
        const next = {...current, ...change(current)}
        if (JSON.stringify(next) === JSON.stringify(current)) return
        return {...devices, [root]: {...record(devices[root]), ...next}}
    })

    const pin = (paths: string[], on: boolean) => updateVault(data => ({
        ...data, pinned: on ? [...new Set([...data.pinned, ...paths])] : data.pinned.filter(p => !paths.includes(p)),
    }))
    const shortcut = (key: string, on?: boolean) => updateVault(data => ({...data, shortcuts: toggled(data.shortcuts, key, on)}))
    const setDeep = (key: string, on?: boolean) => updateVault(data => ({...data, deep: toggled(data.deep, key, on)}))
    const setSort = (key: string, change: Partial<Sort>) => updateVault(data => ({
        ...data, sort: {...data.sort, [key]: {...DEFAULT_SORT, ...record(data.sort[key]), ...change}},
    }))
    const setLook = (key: string, change: Look) => updateVault(data => {
        const looks = {...data.looks}
        const look = {...record(looks[key]), ...change}
        if (!look.color) delete look.color
        if (!look.icon) delete look.icon
        if (Object.keys(look).length) looks[key] = look
        else delete looks[key]
        return {...data, looks}
    })
    const rename = (moves: Moves) => Promise.all([
        updateVault(data => renamed(data, moves)),
        updateDevice(data => ({recent: data.recent.map(moves.path), chosen: data.chosen && moves.key(data.chosen)})),
    ])

    return {ready: Promise.all([portable.ready, local.ready]), vault, device, updateDevice, pin, shortcut, setDeep, setSort, setLook, rename}
}
