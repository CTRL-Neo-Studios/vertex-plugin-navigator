import {expect, test} from 'bun:test'
import {parseFrontmatter} from '@type32/codemirror-rich-obsidian-editor'
import type {DocumentSnapshot} from '@type32/vertex-plugin'
// The SDK's vault module is provided at runtime by Vertex, not by its type package.
import * as vault from '../../vertex/shared/utils/vault'
import {tagWriter} from './tags'

const tagEdit = tagWriter(vault)
const draft: DocumentSnapshot = {
    uuid: 'a', path: 'A.md', source: 'editor', revision: 'unsaved',
    text: '---\ntag: [Draft, just/typed]\nstatus: pending\n---\nUnfinished paragraph…',
}

test('adding a tag preserves the live tag list, singular key, other fields, text and revision', () => {
    const edit = tagEdit(draft, 'review')!
    expect(edit.snapshot).toBe(draft)
    expect(parseFrontmatter(edit.text).data).toEqual({tag: ['Draft', 'just/typed', 'review'], status: 'pending'})
    expect(edit.text.endsWith('---\nUnfinished paragraph…')).toBe(true)
    expect(tagEdit(draft, 'draft')).toBeUndefined()
})

test('a drop cannot replace incomplete frontmatter while the author is typing', () => {
    expect(() => tagEdit({...draft, text: '---\ntags: [draft,\n---\nBody'}, 'review')).toThrow()
    expect(() => tagEdit({...draft, text: '---\ntags: draft'}, 'review')).toThrow()
})
