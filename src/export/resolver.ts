import * as path from 'path';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { t } from '../i18n/helpers';
import type { Draft, ExportSettings, PlatformKey } from './config';
import { relativeInside } from './output';
import { resourceRoot } from './resources';

export const platform: PlatformKey = process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux';
export const localValue = (values: ExportSettings['pandoc']) => values[platform] || values['*'] || '';
export const unix = (file: string) => path.sep === '/' ? file : file.replace(/\\/g, '/');

export interface Source {
    file: string;
    vault: string;
    plugin: string;
    attachment: string;
    embeds: string[];
    metadata: Record<string, unknown>;
    markdown: boolean;
}

export function pandocPath(settings: ExportSettings): string {
    const configured = localValue(settings.pandoc).trim();
    if (configured) return configured.replace(/^"(.*)"$/, '$1');
    const paths = platform === 'win32'
        ? [process.env.LOCALAPPDATA, process.env.ProgramFiles].filter(Boolean).map(dir => path.join(dir!, 'Pandoc', 'pandoc.exe'))
        : ['/opt/homebrew/bin/pandoc', '/usr/local/bin/pandoc'];
    return paths.find(file => existsSync(file)) ?? 'pandoc';
}

// User-authored templates are executable code. Values are supplied as data, never
// concatenated into the program. A tagged template preserves Windows path literals.
export function render(template: string, values: Record<string, unknown>): string {
    if (!template.includes('${')) return template;
    const names = new Map(Object.keys(values).map(key => [key.toLowerCase(), key]));
    const context = new Proxy(values, {
        has(obj, key) {
            return typeof key === 'string' && (key in obj || names.has(key.toLowerCase()));
        },
        get(obj, key) {
            if (typeof key !== 'string') return undefined;
            return obj[key in obj ? key : names.get(key.toLowerCase()) ?? key];
        }
    });
    const evaluate = new Function('scope', 'with (scope) { return String.raw`' + template + '`; }');
    return evaluate.call(values, context);
}

export function variables(source: Source, request: Draft, directory: string, filename = request.filename) {
    const current = path.parse(source.file);
    return {
        currentPath: unix(source.file), currentDir: unix(current.dir),
        currentFileName: current.name, currentFileFullName: current.base,
        outputDir: unix(directory), outputPath: unix(path.join(directory, filename)),
        outputFileName: path.parse(filename).name, outputFileFullName: filename,
        pluginDir: unix(source.plugin), luaDir: unix(path.join(resourceRoot(source.plugin), 'lua')),
        templateDir: unix(path.join(resourceRoot(source.plugin), 'textemplate')),
        vaultDir: unix(source.vault), attachmentFolderPath: unix(source.attachment),
        embedDirs: source.embeds.map(unix).join(path.delimiter),
        metadata: source.metadata, options: { ...request.options, textemplate: unix(request.layout) || null },
        fromFormat: source.markdown ? 'markdown' : 'markdown+wikilinks_title_after_pipe'
    };
}

export function environment(settings: ExportSettings, vars: ReturnType<typeof variables>) {
    const home = process.env.HOME || homedir();
    const inherited = Object.entries(process.env).filter(([, value]) => value !== undefined);
    const env: Record<string, string> = Object.fromEntries(inherited) as Record<string, string>;
    const original = env.PATH || env.Path || '';
    if (platform === 'win32') delete env.Path;
    env.HOME = home;
    env.PATH = platform === 'darwin' ? '/opt/homebrew/bin:/usr/local/bin:/Library/TeX/texbin:' + original
        : platform === 'win32' ? path.join(home, 'AppData', 'Local', 'Pandoc') + ';' + original : original;
    env.TEXINPUTS = vars.templateDir + '/' + path.delimiter + (env.TEXINPUTS || '');
    const values = new Map<string, string>();
    for (const key of ['*', platform]) {
        for (const item of settings.env) if (item.platform === key) values.set(item.name, item.value);
    }
    const context = { ...env, ...vars };
    for (const [key, value] of values) env[key] = render(value, context);
    return env;
}

// Tokenize the Pandoc argument string only. No shell expansion or evaluation of
// metacharacters. Accept quoted values, including --key="a b" and Windows paths.
export function splitArguments(input: string): string[] {
    const args: string[] = [];
    let token = '', quote = '', started = false;
    for (let i = 0; i < input.length; i++) {
        const c = input[i];
        if (!quote && /\s/.test(c)) {
            if (started) args.push(token);
            token = '';
            started = false;
            continue;
        }
        if (c === '\\' && input[i + 1] === '"' && quote !== "'") token += input[++i];
        else if (quote && c === quote) quote = '';
        else if (!quote && (c === '"' || (c === "'" && (!started || token.endsWith('='))))) quote = c;
        else token += c;
        started = true;
    }
    if (quote) throw new Error(t('export.quote'));
    if (started) args.push(token);
    return args;
}

export function pandocArgs(source: Source, request: Draft, stage: string, env: Record<string, string>) {
    const { preset, directory, filename } = request;
    const context = { ...variables(source, request, directory), env };
    const args = [preset.arguments, preset.extra, request.extra].flatMap(part => splitArguments(render(part, context)));
    const finalArgs: string[] = [];
    let output = filename;
    let media = false;
    function stagePath(value: string) {
        const relative = relativeInside(directory, path.resolve(directory, value));
        return unix(path.join(stage, relative));
    }
    for (let i = 0; i < args.length; i++) {
        const item = args[i];
        if (item === '-o' || item === '--output' || item.startsWith('--output=') || /^-o./.test(item)) {
            const name = item === '-o' || item === '--output' ? args[++i] : item.replace(/^(--output=|-o=?)/, '');
            if (!name || name === '-') throw new Error(t('export.filenameError'));
            output = relativeInside(directory, path.resolve(directory, name));
            if (!output) throw new Error(t('export.filenameError'));
        } else if (item === '--extract-media' || item.startsWith('--extract-media=')) {
            const value = item === '--extract-media' ? args[++i] : item.slice('--extract-media='.length);
            if (!value) throw new Error(t('export.filenameError'));
            finalArgs.push('--extract-media=' + stagePath(value));
            media = true;
        } else if (/^(?:--variable=|-V)?media_dir=/.test(item)) {
            const offset = item.indexOf('media_dir=') + 'media_dir='.length;
            finalArgs.push(item.slice(0, offset) + stagePath(item.slice(offset)));
        } else {
            finalArgs.push(item);
        }
    }
    const resources = [...new Set([path.dirname(source.file), source.attachment, ...source.embeds])];
    for (const folder of resources) finalArgs.push('--resource-path=' + unix(folder));
    return { output, media, args: [source.file, ...finalArgs, '-o', unix(path.join(stage, output))] };
}
