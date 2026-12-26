import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { normalizeSettings } from '../src/settings';
import { normalizeExport, draft, switchPreset } from '../src/export/config';
import { environment, pandocArgs, render, splitArguments, variables, platform, type Source } from '../src/export/resolver';
import { vaultPreferences } from '../src/utils/vault-preferences';
import { captureExport, initialDraft } from '../src/export/manager';
import { execute, validate } from '../src/export/executor';
import { publish, version } from '../src/export/output';

describe('export preferences', () => {
    it('isolates command, output parameters and environment for an in-flight export', () => {
        const settings = normalizeExport(null);
        settings.env.push({ name: 'X', platform, value: 'first' });
        const request = draft(settings.presets[0], 'a', 'out');
        const task = captureExport(settings, request);
        settings.env[0].value = 'second';
        request.directory = 'other';
        request.preset.command = 'changed';
        expect(task.settings.env[0].value).toBe('first');
        expect(task.request.directory).toBe('out');
        expect(task.request.preset.command).not.toBe('changed');
    });
    it('tolerates unavailable and invalid vault preferences without creating paths', () => {
        for (const vault of [{}, { getConfig: () => 1 }, { getConfig: () => { throw Error(); } }])
            expect(vaultPreferences(vault as any)).toEqual({ attachmentFolder: '/', markdown: false });
    });
    it('preserves other modules and keeps settings independent across loads', () => {
        const first = normalizeSettings({ myToc: { title: 'Overview' } });
        const cfg = first.myExport;
        expect(cfg.presets).toHaveLength(17);
        cfg.presets[0].name = 'Renamed';
        cfg.presets[0].options.push({ key: 'x', kind: 'checkbox', choices: [], label: 'x' });
        cfg.env.push({ name: 'VAR', platform, value: 'ok' });
        cfg.lastSuccessful[platform] = { id: 'markdown', layout: '', directory: 'example' };
        cfg.pandoc[platform] = 'custom pandoc';
        const second = normalizeSettings(JSON.parse(JSON.stringify(first)));
        expect(second.myExport).toEqual(cfg);
        expect(second.myToc.title).toBe('Overview');
        expect(normalizeSettings(null).myExport.presets[0].name).toBe('Markdown');
        expect(initialDraft(second.myExport, 'Next', 'source', 'docs', true).request).toMatchObject({
            filename: 'Next.md', directory: 'example', preset: { name: 'Renamed' }, options: { x: false }
        });
    });
    it('handles damaged data and preserves an intentionally empty preset list', () => {
        expect(normalizeExport({ env: [null, 1], lastSuccessful: 1, presets: 'bad' })).toEqual(normalizeExport(null));
        expect(normalizeExport({ presets: [] }).presets).toEqual([]);
    });
    it('does not silently reuse another preset after deletion or a layout change', () => {
        const prefs = normalizeExport(null);
        prefs.lastSuccessful[platform] = { id: 'gone', directory: 'target', layout: 'abc.tex' };
        expect(initialDraft(prefs, 'A', 'src', 'docs', true).issue?.field).toBe('preset');
        prefs.lastSuccessful[platform]!.id = 'docx';
        expect(initialDraft(prefs, 'A', 'src', 'docs', true).issue?.field).toBe('preset');
        prefs.directoryMode = 'same';
        expect(initialDraft(prefs, 'A', 'src', 'docs', false).request.directory).toBe('src');
        expect(initialDraft(prefs, 'A', 'src', 'docs', true).request.directory).toBe('target');
    });
    it('keeps extensions, draft arguments and layout scoped to the preset', () => {
        const presets = normalizeExport(null).presets;
        const memo = new Map();
        const pdf = draft(presets.find(p => p.id === 'pdf')!, '报告.v2', '原目录', 'neurips.tex');
        pdf.extra = '--toc';
        const doc = switchPreset(pdf, presets.find(p => p.id === 'docx')!, memo);
        expect(doc).toMatchObject({ filename: '报告.v2.docx', extra: '', layout: '' });
        doc.directory = '目标目录';
        doc.filename = '更名.v3';
        expect(switchPreset(doc, pdf.preset, memo)).toMatchObject({
            filename: '更名.v3.pdf', directory: '目标目录', extra: '--toc', layout: 'neurips.tex'
        });
    });
});

describe('output transactions', () => {
    let root: string, stage: string, directory: string, original: string, file: string;
    let source: Source;
    let settings: ReturnType<typeof normalizeExport>;
    const run = (confirm = async (_files: string[]) => true) => publish({ stage, directory, source: file, original, confirm });
    beforeEach(async () => {
        await fs.mkdir('build', { recursive: true });
        root = await fs.mkdtemp(path.resolve('build', 'test-export-'));
        directory = path.join(root, 'out');
        stage = path.join(root, 'stage');
        await fs.mkdir(directory);
        await fs.mkdir(stage);
        file = path.join(directory, '原文.md');
        await fs.writeFile(file, 'original');
        original = (await version(file))!;
        settings = normalizeExport({});
        source = { file, vault: root, plugin: root, attachment: root, embeds: [], markdown: true, metadata: { title: 'Report' } };
    });
    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(root, { force: true, recursive: true });
    });
    it('asks once for all conflicts, keeps unrelated files and never writes on cancel', async () => {
        await fs.writeFile(path.join(stage, '原文.md'), 'updated');
        await fs.writeFile(path.join(stage, 'new'), 'new');
        await fs.writeFile(path.join(directory, 'other'), 'keep');
        await fs.writeFile(path.join(stage, 'image'), '2');
        await fs.writeFile(path.join(directory, 'image'), '1');
        const refuse = vi.fn(async () => false);
        expect(await run(refuse)).toBeNull();
        expect(refuse).toHaveBeenCalledTimes(1);
        expect(refuse).toHaveBeenCalledWith(expect.arrayContaining([file, path.join(directory, 'image')]), file);
        expect(await fs.readFile(file, 'utf8')).toBe('original');
        expect(await version(path.join(directory, 'new'))).toBeUndefined();
        await run();
        expect(await fs.readFile(file, 'utf8')).toBe('updated');
        expect(await fs.readFile(path.join(directory, 'other'), 'utf8')).toBe('keep');
    });
    it('rechecks files that changed during confirmation', async () => {
        await fs.writeFile(path.join(stage, '原文.md'), 'replace');
        await expect(run(async () => { await fs.writeFile(file, 'external edit'); return true; })).rejects.toThrow();
        expect(await fs.readFile(file, 'utf8')).toBe('external edit');
    });
    it('restores earlier files if the last publication fails', async () => {
        for (const name of ['a','b']) {
            await fs.writeFile(path.join(stage, name), 'new');
            await fs.writeFile(path.join(directory, name), 'old');
        }
        const link = fs.link.bind(fs);
        vi.spyOn(fs, 'link').mockImplementation(async (a, b) => {
            if (String(a).endsWith('new-1')) throw new Error('busy');
            await link(a, b);
        });
        await expect(run()).rejects.toThrow('busy');
        for (const name of ['a','b']) expect(await fs.readFile(path.join(directory, name), 'utf8')).toBe('old');
    });
    it('rejects a junction under the output directory', async () => {
        const alias = path.join(directory, 'alias');
        const outside = path.join(root, 'outside');
        await fs.mkdir(outside);
        try {
            await fs.symlink(outside, alias, 'junction');
        } catch (error) {
            // Restricted Windows runners may disallow creating reparse points.
            if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
            const stat = fs.lstat.bind(fs);
            vi.spyOn(fs, 'lstat').mockImplementation((name, options) => name === alias
                ? Promise.resolve({ isDirectory: () => false, isSymbolicLink: () => true } as any)
                : stat(name, options));
        }
        await fs.mkdir(path.join(stage, 'alias'));
        await fs.writeFile(path.join(stage, 'alias', 'escape'), 'no');
        await expect(run()).rejects.toThrow();
        expect(await version(path.join(outside, 'escape'))).toBeUndefined();
    });
    it('validates layout, directory, executable and name before invocation', async () => {
        const req = draft(settings.presets.find(p => p.id === 'pdf')!, 'A', directory, 'missing.tex');
        expect((await validate(req, settings, root))?.field).toBe('layout');
        req.layout = '';
        settings.pandoc[platform] = path.join(root, 'missing');
        expect((await validate(req, settings, root))?.field).toBe('settings');
        req.directory = path.join(root, 'gone');
        expect((await validate(req, settings, root))?.field).toBe('directory');
        req.filename = '../original.md';
        expect((await validate(req, settings, root))?.field).toBe('filename');
    });
    it('supports JS, combined environments, quoted paths and safe Pandoc output rebasing', () => {
        const req = draft(settings.presets[0], '文件 & name', directory);
        const vars = variables(source, req, directory);
        const key = 'NA_TEST_VALUE';
        settings.env = [{ name: key, platform: '*', value: 'common' }, { name: key, platform, value: '${metadata.title.toUpperCase()}' }];
        const env = environment(settings, vars);
        expect(env[key]).toBe('REPORT');
        expect(render('${CurrentFileName} ${[1, 2].map(n => n*2).join("-")} ${env.NA_TEST_VALUE}', { ...vars, env }))
            .toBe('原文 2-4 REPORT');
        expect(splitArguments('--toc -V title="Two words" "D:\\Office Files\\style"')).toEqual(['--toc', '-V', 'title=Two words', 'D:\\Office Files\\style']);
        req.extra = '--output="nested/revised file.md"';
        const plan = pandocArgs(source, req, stage, env);
        expect(plan.output).toBe(path.join('nested', 'revised file.md'));
        expect(plan.args.filter(arg => arg === '-o')).toHaveLength(1);
        req.extra = '-o ../other';
        expect(() => pandocArgs(source, req, stage, env)).toThrow();
    });
    it('runs a custom command without Pandoc and confirms its managed output', async () => {
        const p = settings.presets[0];
        p.type = 'custom';
        p.showOutput = true;
        p.command = '"${env.NODE_EXE}" "${vaultDir}/copy.cjs" "${currentPath}" "${outputPath}"';
        settings.env.push({ name: 'NODE_EXE', platform, value: process.execPath });
        await fs.writeFile(path.join(root, 'copy.cjs'), "require('fs').copyFileSync(process.argv[2],process.argv[3]); console.log('done')");
        const request = draft(p, '原文', directory);
        const confirm = vi.fn(async () => false);
        expect(await execute({ request, settings, source, confirm })).toBeNull();
        expect(confirm).toHaveBeenCalledTimes(1);
        const result = await execute({ request, settings, source, confirm: async () => true });
        expect(result?.output).toBe('done');
        expect(result?.file).toBe(file);
    });
});
