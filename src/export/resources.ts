import { promises as fs } from 'fs';
import * as path from 'path';
import text0 from './lua/citefilter.lua?raw';
import text1 from './lua/markdown.lua?raw';
import text2 from './lua/markdown+hugo.lua?raw';
import text3 from './lua/math_block.lua?raw';
import text4 from './lua/newline_to_para.lua?raw';
import text5 from './lua/pdf.lua?raw';
import text6 from './lua/polyfill.lua?raw';
import text7 from './lua/shift_headings.lua?raw';
import text8 from './lua/url.lua?raw';
import text9 from './textemplate/dissertation.tex?raw';
import text10 from './textemplate/neurips.sty?raw';
import text11 from './textemplate/neurips.tex?raw';

const resources: Record<string, string> = {
    'lua/citefilter.lua': text0,
    'lua/markdown.lua': text1,
    'lua/markdown+hugo.lua': text2,
    'lua/math_block.lua': text3,
    'lua/newline_to_para.lua': text4,
    'lua/pdf.lua': text5,
    'lua/polyfill.lua': text6,
    'lua/shift_headings.lua': text7,
    'lua/url.lua': text8,
    'textemplate/dissertation.tex': text9,
    'textemplate/neurips.sty': text10,
    'textemplate/neurips.tex': text11,
};

// Bump when the bundled files change. Never replace a user's external templates.
export const resourceRoot = (pluginDir: string) => path.join(pluginDir, 'export-assets', 'v1');

export async function ensureResources(pluginDir: string): Promise<void> {
    const root = resourceRoot(pluginDir);
    const marker = path.join(root, '.ready');
    if (await fs.stat(marker).then(s => s.isFile(), () => false)) return;
    for (const [file, text] of Object.entries(resources)) {
        const destination = path.join(root, file);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        try {
            await fs.writeFile(destination, text, { encoding: 'utf8', flag: 'wx' });
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
    }
    await fs.writeFile(marker, '1');
}
