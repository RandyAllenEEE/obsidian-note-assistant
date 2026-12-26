import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { builtins, draft, normalizeExport } from '../src/export/config';
import { execute, checkPandoc } from '../src/export/executor';
import { ensureResources } from '../src/export/resources';
import { platform, type Source } from '../src/export/resolver';

const bin = process.env.PANDOC_TEST;
const pdf = process.env.PDF_TEST_ENGINE;
const settings = normalizeExport({});
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

describe.skipIf(!bin)('real Pandoc', () => {
    let root: string;
    let source: Source;
    beforeAll(async () => {
        await fs.mkdir('build', { recursive: true });
        root = await fs.mkdtemp(path.resolve('build', '导出 & QA-'));
        settings.pandoc[platform] = bin!;
        const file = path.join(root, '报告.v2.md');
        source = { file, vault: root, attachment: root, embeds: [], plugin: path.join(root, '工具 resources'), markdown: true, metadata: {} };
        await ensureResources(source.plugin);
        await fs.writeFile(path.join(root, '波形.png'), image);
        await fs.writeFile(file, [
            '---', 'title: Export', 'references:', '  - id: example', '    type: book', '    title: Test', '---',
            '# Chapter', '', 'Voltage $V=1$ [@example]', '', '![Image](波形.png)'
        ].join('\n'));
    });
    afterAll(async () => { if (root) await fs.rm(root, { force: true, recursive: true }); });
    it('detects the configured binary', async () => expect(await checkPandoc(settings)).toMatch(/pandoc.*3\./));
    for (const preset of builtins()) {
        it.skipIf(preset.id === 'pdf' && !pdf)(preset.name, async () => {
            const directory = path.join(root, preset.id);
            await fs.mkdir(directory);
            const request = draft(preset, '故障穿越.v2', directory);
            if (preset.id === 'pdf') request.preset.extra = '--citeproc --pdf-engine=' + pdf;
            const confirm = vi.fn(async () => true);
            const job = { settings, source, request, confirm };
            const result = await execute(job);
            expect(confirm).not.toHaveBeenCalled();
            const bytes = await fs.readFile(result!.file);
            expect(bytes.length).toBeGreaterThan(0);
            if (['docx','odt','pptx','epub'].includes(preset.id)) expect(bytes.subarray(0, 2).toString()).toBe('PK');
            if (preset.id === 'pdf') expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
            if (preset.id === 'bibtex') expect(bytes.toString()).toContain('example');
            if (['markdown','hugo','textbundle','typst','latex'].includes(preset.id)) {
                const picture = result!.files.find(file => file.endsWith('.png'));
                expect(picture, bytes.toString().slice(-600)).toBeDefined();
                expect(await fs.readFile(picture!)).toEqual(image);
                expect(bytes.toString()).not.toContain('note-assistant-');
                if (preset.id === 'textbundle') {
                    expect(result!.file).toMatch(/\.textbundle[/\\]text.md$/);
                    expect(bytes.toString()).toContain('assets/');
                }
                if (preset.id === 'markdown') {
                    expect(bytes.toString()).toContain('-media/');
                    const decline = vi.fn(async () => false);
                    expect(await execute({ ...job, confirm: decline })).toBeNull();
                    expect(decline).toHaveBeenCalledTimes(1);
                    expect(decline.mock.calls[0][0]).toHaveLength(2);
                }
            }
        }, 120000);
    }
    it.each(['dissertation.tex','neurips.tex'])('loads %s', async layout => {
        const request = draft(settings.presets.find(p => p.id === 'latex')!, 'paper', root, layout);
        const result = await execute({ settings, source, request, confirm: async () => true });
        expect(await fs.readFile(result!.file, 'utf8')).toContain('\\documentclass');
    });
    it('runs the post command only after confirmation and reports a distinct post error', async () => {
        const preset = { ...settings.presets.find(p => p.id === 'docx')!, after: true,
            command: '"${env.EXPORT_NODE}" "${vaultDir}/after.cjs" "${outputPath}"' };
        const options = { ...settings, env: [{ platform, name: 'EXPORT_NODE', value: process.execPath }] };
        const request = draft(preset, 'post', root);
        const marker = path.join(root, 'post.docx.done');
        await fs.writeFile(path.join(root, 'after.cjs'),
            "const fs = require('fs'); const file = process.argv[2]; if(!fs.existsSync(file)) process.exit(2); fs.appendFileSync(file+'.done','1')");
        const job = { source, settings: options, request, confirm: async () => true };
        await execute(job);
        expect(await execute({ ...job, confirm: async () => false })).toBeNull();
        expect(await fs.readFile(marker, 'utf8')).toBe('1');
        await fs.writeFile(path.join(root, 'after.cjs'), 'process.exit(42)');
        await expect(execute(job)).rejects.toThrow(/post-export command failed/);
        expect((await fs.readFile(path.join(root, 'post.docx'))).subarray(0, 2).toString()).toBe('PK');
    });
    it('never overwrites the source if the converter fails', async () => {
        const request = draft(settings.presets[0], '报告.v2', root);
        const before = await fs.readFile(source.file);
        request.extra = '--invalid-test-option';
        const confirm = vi.fn(async () => true);
        await expect(execute({ settings, source, request, confirm })).rejects.toThrow();
        expect(confirm).not.toHaveBeenCalled();
        expect(await fs.readFile(source.file)).toEqual(before);
    });
});
