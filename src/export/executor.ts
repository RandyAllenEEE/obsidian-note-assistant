import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import * as path from 'path';
import { t } from '../i18n/helpers';
import type { Draft, ExportSettings } from './config';
import { environment, pandocArgs, pandocPath, render, unix, variables, type Source } from './resolver';
import { publish, scratch, version, type Confirm } from './output';
import { resourceRoot } from './resources';

export type Field = 'preset' | 'filename' | 'layout' | 'directory' | 'settings';
export interface Issue { field: Field; message: string }
export class ExportConfigError extends Error {}

function prepare<T>(resolve: () => T): T {
    try {
        return resolve();
    } catch (error) {
        throw new ExportConfigError(error instanceof Error ? error.message : String(error));
    }
}

async function exists(location: string, directory = false) {
    try {
        const stat = await fs.stat(location);
        return directory ? stat.isDirectory() : stat.isFile();
    } catch { return false; }
}

export function layoutPath(plugin: string, layout: string): string {
    return path.isAbsolute(layout) ? layout : path.join(resourceRoot(plugin), 'textemplate', layout);
}

export async function validate(request: Draft, settings: ExportSettings, plugin: string): Promise<Issue | undefined> {
    const { preset, filename, directory, layout } = request;
    if (!settings.presets.some(p => p.id === preset.id))
        return { field: 'preset', message: t('export.missingPreset') };
    if (!filename.trim() || filename === '.' || filename === '..' || /[\\/\0\r\n]/.test(filename) ||
        (process.platform === 'win32' && (/[<>:"|?*]|[. ]$/.test(filename) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(filename))))
        return { field: 'filename', message: t('export.filenameError') };
    if (!path.isAbsolute(directory) || !await exists(directory, true))
        return { field: 'directory', message: t('export.missingDirectory', { path: directory }) };
    if (layout && (!preset.layout || !await exists(layoutPath(plugin, layout))))
        return { field: 'layout', message: t('export.missingLayout', { path: layout }) };
    if ((preset.type === 'custom' || preset.after) && !preset.command.trim())
        return { field: 'settings', message: t('export.missingCommand') };
    if (preset.type === 'pandoc') {
        if (!preset.arguments.trim()) return { field: 'settings', message: t('export.invalidArgs') };
        const bin = pandocPath(settings);
        if (/[\\/]/.test(bin) && !await exists(bin))
            return { field: 'settings', message: t('export.missingPandoc', { path: bin }) };
    }
}

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, signal?: AbortSignal, shell = false): Promise<string> {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { cwd, env, windowsHide: true, shell, signal, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '', stderr = '';
        child.stdout.setEncoding('utf8').on('data', chunk => { stdout = (stdout + chunk).slice(-65536); });
        child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-65536); });
        child.once('error', error => {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !shell)
                reject(new ExportConfigError(t('export.missingPandoc', { path: command })));
            else reject(error);
        });
        child.once('close', code => {
            if (code === 0) resolve([stdout, stderr].filter(Boolean).join('\n').trim());
            else reject(new Error((stderr || stdout).trim() || t('export.exit', { code: String(code) })));
        });
    });
}

export async function checkPandoc(settings: ExportSettings, signal?: AbortSignal) {
    const value = await run(pandocPath(settings), ['--version'], process.cwd(), process.env, signal);
    return value.split(/\r?\n/)[0];
}

export interface Job {
    source: Source;
    request: Draft;
    settings: ExportSettings;
    confirm: Confirm;
    signal?: AbortSignal;
    progress?: (message: string) => void;
}

export async function execute({ source, request, settings, confirm, signal, progress }: Job) {
    const { preset, directory } = request;
    const problem = await validate(request, settings, source.plugin);
    if (problem) throw new Error(problem.message);
    const original = await version(source.file);
    if (!original) throw new Error(t('export.noNote'));
    const cwd = path.dirname(source.file);
    const layout = request.layout ? layoutPath(source.plugin, request.layout) : '';
    const prepared = { ...request, layout };
    return scratch(async stage => {
        signal?.throwIfAborted();
        progress?.(t('export.converting', { name: preset.name }));
        const custom = preset.type === 'custom';
        const context = variables(source, prepared, custom ? stage : directory);
        const env = prepare(() => environment(settings, context));
        let primary = request.filename;
        let output = '';
        if (custom) {
            const command = prepare(() => render(preset.command, { ...context, env }));
            output = await run(command, [], cwd, env, signal, true);
        } else {
            const plan = prepare(() => pandocArgs(source, prepared, stage, env));
            primary = plan.output;
            const actual = path.join(stage, primary);
            await fs.mkdir(path.dirname(actual), { recursive: true });
            await run(pandocPath(settings), plan.args, cwd, env, signal);
            if (!await version(actual)) throw new Error(t('export.noOutput'));
            // Pandoc can put absolute --extract-media paths in the LaTeX source.
            if (plan.media && path.extname(primary).toLowerCase() === '.tex') {
                const prefix = unix(path.relative(path.dirname(primary), '.'));
                const content = await fs.readFile(actual, 'utf8');
                const fixed = content.split(unix(stage) + '/').join(prefix ? prefix + '/' : '');
                if (fixed !== content) await fs.writeFile(actual, fixed);
            }
        }
        progress?.(t('export.checking'));
        const files = await publish({ stage, directory, source: source.file, original, confirm, signal });
        if (files === null) return null;
        if (!custom && !files.length) throw new Error(t('export.noOutput'));
        const target = path.join(await fs.realpath(directory), primary);
        const file = files.find(f => f === target) ?? files[0];
        if (!custom && preset.after) {
            try {
                const final = variables(source, prepared, path.dirname(target), path.basename(target));
                await run(render(preset.command, { ...final, env }), [], cwd, env, signal, true);
            } catch (error) {
                throw new Error(t('export.postFailed', { file: target, reason: String(error) }));
            }
        }
        return { file, files, output: preset.showOutput ? output : '' };
    });
}
