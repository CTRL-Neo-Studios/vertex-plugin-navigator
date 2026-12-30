import {frontmatterRange} from '@type32/codemirror-rich-obsidian-editor'
import type {DocumentSnapshot} from '@type32/vertex-plugin'
import type * as Vault from '@type32/vertex-plugin/vault'

/** Use the same YAML reader as the writer, on the exact text whose revision will be checked. */
export function tagWriter({obsidianYaml, retag, setFrontmatterProperty}: Pick<typeof Vault, 'obsidianYaml' | 'retag' | 'setFrontmatterProperty'>) {
    const yaml = obsidianYaml(frontmatterRange)
    return (snapshot: DocumentSnapshot, tag: string) => {
        const range = frontmatterRange(snapshot.text)
        const parsed = range && 'yaml' in range ? yaml.parseYaml(range.yaml) : undefined
        if (parsed?.error) throw parsed.error
        const properties = parsed?.data && typeof parsed.data === 'object' ? parsed.data as Record<string, unknown> : {}
        const change = retag(properties, tag, true)
        if (change) return {snapshot, text: setFrontmatterProperty(snapshot.text, change.key, change.tags, yaml)}
    }
}
