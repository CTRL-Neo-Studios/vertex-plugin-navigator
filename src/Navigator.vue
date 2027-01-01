<script setup lang="ts">
import type {PanelViewProps} from '@type32/vertex-plugin'
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch, watchEffect} from 'vue'
import ListPane from './ListPane.vue'
import NavPane from './NavPane.vue'
import {useNavigator} from './navigator'
import type {State} from './state'

/**
 * A navigator: the navigation pane and the list pane, side by side when there's room, else one at a time. In a tab
 * the list is cards in columns.
 */
const props = defineProps<PanelViewProps & { state: State }>()
const nav = useNavigator(props.state, props.placement)
const {session, t} = nav

const root = useTemplateRef<HTMLElement>('root')
const width = ref(0)
const resize = new ResizeObserver(([entry]) => { width.value = entry!.contentRect.width })
watch(root, el => el && resize.observe(el))
onBeforeUnmount(() => resize.disconnect())
const dual = computed(() => width.value >= nav.config.value.dualPaneWidth)

// In one-pane mode the focused control disappears when entering a folder or going back.
const list = useTemplateRef<InstanceType<typeof ListPane>>('list')
watch(nav.pane, async pane => {
    // v-show restores the tree in a post-render hook. A hidden row cannot take focus.
    await nextTick()
    if (dual.value || pane !== nav.pane.value) return
    if (pane === 'list') list.value?.focus()
    else root.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(nav.key.value)}"]`)?.focus()
})

// The panel's header: New note and New folder where the list is, and Collapse all.
watchEffect(() => {
    const [note, folder] = nav.newItems.value
    props.actions([
        ...[note, folder].filter(item => !!item).map((item, i) => ({id: i ? 'newFolder' : 'newNote', label: item.label, icon: item.icon!, onSelect: item.onSelect!})),
        {
            id: 'collapse', label: t('collapse'), icon: 'i-lucide-chevrons-down-up',
            onSelect: () => {
                session.files.openFolders.value = []
                void props.state.updateDevice(() => ({open: []}))
            },
        },
    ])
})
</script>

<template>
    <!-- The panel has padding of its own; a tab's page has none. -->
    <div ref="root" data-part="navigator" data-flow :data-flow-from="nav.pane.value === 'list' ? 'right' : 'left'" :data-drop="nav.mode.value" :class="['tw:relative tw:flex tw:h-full tw:min-h-0 tw:w-full tw:min-w-0 tw:gap-2', placement === 'tab' && 'tw:px-2']">
        <!-- Kept while the list shows alone, so its scroll stays. An element of its own: the pane's root is a menu, which has none. -->
        <div v-show="dual || nav.pane.value === 'nav'" :class="['tw:min-h-0', dual ? 'tw:w-64 tw:shrink-0 tw:[--panel-gutter:0px]' : 'tw:w-full']">
            <NavPane :nav="nav"/>
        </div>
        <ListPane
            v-if="dual || nav.pane.value === 'list'"
            ref="list"
            :nav="nav" :back="!dual" :grid="placement === 'tab'"
            class="tw:min-w-0 tw:flex-1"
            @back="nav.pane.value = 'nav'"
        />
        <div v-if="nav.mode.value" role="status" class="tw:pointer-events-none tw:absolute tw:bottom-2 tw:inset-x-2 tw:z-10 tw:truncate tw:rounded-md tw:bg-elevated tw:p-2 tw:text-xs tw:font-medium tw:shadow-sm" :class="nav.mode.value === 'none' ? 'tw:text-error' : 'tw:text-highlighted'">{{ nav.dropLabel.value }}</div>
    </div>
</template>
