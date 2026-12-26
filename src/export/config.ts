// Shared with mobile. No Node, Electron or platform probes during settings loading.
export const platforms = ['*', 'win32', 'darwin', 'linux'] as const;
export type PlatformKey = typeof platforms[number];
export type Env = { platform: PlatformKey; name: string; value: string };
export type Option = { key: string; label: string; kind: 'text' | 'checkbox' | 'dropdown' | 'file'; choices: string[] };
export type OpenMode = 'inherit' | 'yes' | 'no';

export interface Preset {
    id: string;
    name: string;
    type: 'pandoc' | 'custom';
    extension: string;
    arguments: string;
    extra: string;
    layout: boolean;
    options: Option[];
    command: string;
    after: boolean;
    showOutput: boolean;
    open: OpenMode;
    reveal: OpenMode;
}

export interface LastExport {
    id: string;
    directory: string;
    layout: string;
}

export interface ExportSettings {
    enabled: boolean;
    directoryMode: 'auto' | 'same' | 'custom';
    directory: Partial<Record<PlatformKey, string>>;
    pandoc: Partial<Record<PlatformKey, string>>;
    env: Env[];
    presets: Preset[];
    lastSuccessful: Partial<Record<PlatformKey, LastExport>>;
    open: boolean;
    reveal: boolean;
    progress: boolean;
}

const base = '-f ${fromFormat} --resource-path="${currentDir}" --resource-path="${attachmentFolderPath}"';
const md = '--lua-filter="${luaDir}/markdown.lua"';
const tex = '${options.textemplate ? `--resource-path="${templateDir}" --template="${options.textemplate}"` : ""}';

// Adapted from Enhancing Export 1.11.4 (see licenses/Enhancing-Export-MIT.txt).
export function builtins(): Preset[] {
    function preset(name: string, writer: string, ext = writer, flags = '', extra = '', output = '${outputPath}'): Preset {
        return {
            id: writer, type: 'pandoc', name, extension: '.' + ext,
            arguments: [base, flags, '-t ' + writer, '-o "' + output + '"'].filter(Boolean).join(' '),
            extra, layout: writer === 'pdf' || writer === 'latex', options: [],
            command: '', after: false, showOutput: false, open: 'inherit', reveal: 'inherit'
        };
    }
    const markdown = (id: string, name: string, flags: string, output?: string) => ({
        ...preset(name, 'commonmark_x-attributes', 'md', '-s ' + flags, '', output), id
    });
    return [
        markdown('markdown', 'Markdown', md),
        markdown('hugo', 'Markdown (Hugo)', '--lua-filter="${luaDir}/markdown+hugo.lua"'),
        preset('HTML', 'html', 'html', '--lua-filter="${luaDir}/math_block.lua" --embed-resources -s --metadata title="${currentFileName}"',
            '--mathjax="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-svg-full.js"'),
        { ...markdown('textbundle', 'TextBundle', md + ' -V media_dir="${outputDir}/${outputFileName}.textbundle/assets"',
            '${outputDir}/${outputFileName}.textbundle/text.md'), extension: '.textbundle' },
        preset('Typst', 'typst', 'typ', md),
        preset('PDF', 'pdf', 'pdf', '--lua-filter="${luaDir}/pdf.lua" ' + tex, '--pdf-engine=pdflatex'),
        preset('Word (.docx)', 'docx'), preset('OpenOffice', 'odt'), preset('RTF', 'rtf', 'rtf', '-s'),
        preset('EPUB', 'epub'),
        preset('LaTeX', 'latex', 'tex', tex + ' --extract-media="${outputDir}" -s'),
        preset('MediaWiki', 'mediawiki', 'mediawiki', '-s'),
        preset('reStructuredText', 'rst', 'rst', '-s'), preset('Textile', 'textile', 'textile', '-s'),
        preset('OPML', 'opml', 'opml', '-s'),
        preset('Bibliography (.bib)', 'bibtex', 'bib', '--lua-filter="${luaDir}/citefilter.lua"'),
        preset('PowerPoint (.pptx)', 'pptx')
    ];
}

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const str = (v: unknown) => typeof v === 'string' ? v : '';
const mode = (v: unknown): OpenMode => v === 'yes' || v === 'no' ? v : 'inherit';
const list = (v: unknown) => Array.isArray(v) ? v.map(record) : [];

export function normalizeExport(input: unknown): ExportSettings {
    const raw = record(input);
    const result: ExportSettings = {
        enabled: raw.enabled !== false,
        directoryMode: raw.directoryMode === 'same' || raw.directoryMode === 'custom' ? raw.directoryMode : 'auto',
        directory: {}, pandoc: {}, env: [], lastSuccessful: {},
        open: raw.open !== false, reveal: raw.reveal === true, progress: raw.progress !== false,
        presets: Array.isArray(raw.presets) ? [] : builtins()
    };
    for (const key of platforms) {
        const last = record(record(raw.lastSuccessful)[key]);
        if (str(last.id)) result.lastSuccessful[key] = {
            id: str(last.id), directory: str(last.directory), layout: str(last.layout)
        };
        for (const field of ['directory', 'pandoc'] as const) {
            const path = str(record(raw[field])[key]);
            if (path) result[field][key] = path;
        }
    }
    for (const item of list(raw.env)) {
        const platform = platforms.find(p => p === item.platform);
        if (platform && validName(str(item.name))) {
            result.env.push({ platform, name: str(item.name), value: str(item.value) });
        }
    }
    for (const p of list(raw.presets)) {
        if (!str(p.id) || !str(p.name) || result.presets.some(item => item.id === p.id)) continue;
        if (p.type !== 'custom' && p.type !== 'pandoc') continue;
        const options: Option[] = [];
        for (const opt of list(p.options)) {
            const kind = opt.kind;
            if (!validName(str(opt.key)) || !str(opt.label) ||
                (kind !== 'text' && kind !== 'file' && kind !== 'checkbox' && kind !== 'dropdown')) continue;
            options.push({ key: str(opt.key), label: str(opt.label), kind,
                choices: Array.isArray(opt.choices) ? opt.choices.map(str).filter(Boolean) : [] });
        }
        result.presets.push({
            id: str(p.id), name: str(p.name), type: p.type, options, extension: str(p.extension),
            arguments: str(p.arguments), extra: str(p.extra), layout: p.layout === true,
            command: str(p.command), after: p.after === true, showOutput: p.showOutput === true,
            open: mode(p.open), reveal: mode(p.reveal)
        });
    }
    return result;
}

export function validName(name: string): boolean {
    return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) && !['__proto__', 'constructor', 'prototype'].includes(name);
}

export function extension(p: Preset): string {
    const value = p.extension.split(',')[0].trim();
    return !value || value.startsWith('.') ? value : '.' + value;
}

export interface Draft {
    preset: Preset;
    filename: string;
    directory: string;
    layout: string;
    extra: string;
    options: Record<string, string | boolean>;
}

export function draft(preset: Preset, basename: string, directory: string, layout = ''): Draft {
    const options: Draft['options'] = {};
    for (const opt of preset.options) {
        options[opt.key] = opt.kind === 'checkbox' ? false : opt.kind === 'dropdown' ? opt.choices[0] ?? '' : '';
    }
    return { preset, directory, filename: basename + extension(preset), layout: preset.layout ? layout : '', extra: '', options };
}

export function switchPreset(active: Draft, next: Preset, drafts: Map<string, Draft>): Draft {
    drafts.set(active.preset.id, active);
    const ext = extension(active.preset);
    const stem = ext && active.filename.toLowerCase().endsWith(ext.toLowerCase())
        ? active.filename.slice(0, -ext.length) : active.filename;
    const fresh = draft(next, stem, active.directory);
    return { ...(drafts.get(next.id) ?? fresh), filename: stem ? fresh.filename : '', directory: active.directory };
}
