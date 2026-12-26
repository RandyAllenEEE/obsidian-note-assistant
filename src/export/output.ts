import { constants, promises as fs } from 'fs';
import * as path from 'path';
import { tmpdir } from 'os';
import { t } from '../i18n/helpers';

export type Confirm = (existing: string[], source: string) => Promise<boolean>;

export function relativeInside(root: string, file: string): string {
    const relative = path.relative(root, file);
    if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep))
        throw new Error(t('export.unsafe', { file }));
    return relative;
}

export async function scratch<T>(action: (folder: string) => Promise<T>): Promise<T> {
    const folder = await fs.mkdtemp(path.join(tmpdir(), 'note-assistant-'));
    try {
        return await action(folder);
    } finally {
        await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
}

export async function version(file: string): Promise<string | undefined> {
    try {
        const stat = await fs.lstat(file, { bigint: true });
        if (!stat.isFile()) throw new Error(t('export.unsafe', { file }));
        return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
    }
}

async function inventory(folder: string, relative = ''): Promise<string[]> {
    const files: string[] = [];
    for (const entry of await fs.readdir(path.join(folder, relative), { withFileTypes: true })) {
        const file = path.join(relative, entry.name);
        if (entry.isDirectory()) files.push(...await inventory(folder, file));
        else if (entry.isFile()) files.push(file);
        else throw new Error(t('export.unsafe', { file }));
    }
    return files;
}

// The selected root may itself be a junction. Never descend through an existing
// nested junction or symlink when merging a bundle into that root.
async function checkParent(root: string, relative: string, created?: string[]) {
    let current = root;
    for (const part of path.dirname(relative).split(path.sep)) {
        if (part === '.') continue;
        current = path.join(current, part);
        try {
            if (!(await fs.lstat(current)).isDirectory()) throw new Error(t('export.unsafe', { file: current }));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            if (!created) return;
            await fs.mkdir(current);
            created.push(current);
        }
    }
}

async function install(temp: string, file: string) {
    // A hard link publishes a fully written file without clobbering a racing writer.
    try {
        await fs.link(temp, file);
    } catch (error) {
        if (!['ENOTSUP', 'EPERM', 'EXDEV', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        await fs.copyFile(temp, file, constants.COPYFILE_EXCL);
    }
}

interface Change {
    target: string;
    backup?: string;
    installed?: string;
}

export interface Publication {
    stage: string;
    directory: string;
    source: string;
    original: string;
    confirm: Confirm;
    signal?: AbortSignal;
}

export async function publish(job: Publication): Promise<string[] | null> {
    const { stage, directory, source, original, confirm, signal } = job;
    const root = await fs.realpath(directory);
    const files = await inventory(stage);
    if (!files.length) return [];
    const entries = [];
    const seen = new Set<string>();
    for (const relative of files) {
        await checkParent(root, relative);
        const target = path.join(root, relative);
        const key = process.platform === 'win32' ? target.toLowerCase() : target;
        if (seen.has(key)) throw new Error(t('export.unsafe', { file: target }));
        seen.add(key);
        entries.push({ relative, target, expected: await version(target) });
    }
    const conflicts = entries.filter(e => e.expected).map(e => e.target);
    if (conflicts.length && !await confirm(conflicts, await fs.realpath(source))) return null;

    const check = async (target: string, expected?: string) => {
        signal?.throwIfAborted();
        if (await version(target) !== expected) throw new Error(t('export.changed', { file: target }));
    };
    await check(source, original);
    for (const entry of entries) await check(entry.target, entry.expected);

    const work = await fs.mkdtemp(path.join(root, '.na-export-'));
    const changes: Change[] = [];
    const created: string[] = [];
    const unresolved: string[] = [];
    try {
        for (const [i, entry] of entries.entries()) {
            const temp = path.join(work, 'new-' + i);
            await fs.copyFile(path.join(stage, entry.relative), temp, constants.COPYFILE_EXCL);
        }
        await check(source, original);
        for (const [i, { relative, target, expected }] of entries.entries()) {
            await checkParent(root, relative, created);
            await check(target, expected);
            const change: Change = { target };
            changes.push(change);
            if (expected) {
                const backup = path.join(work, 'old-' + i);
                await fs.rename(target, backup);
                change.backup = backup;
            }
            const temp = path.join(work, 'new-' + i);
            await install(temp, target);
            // Leave the temporary hard link alive until the whole batch succeeds.
            change.installed = await version(target);
        }
        return entries.map(e => e.target);
    } catch (error) {
        for (const change of changes.reverse()) {
            try {
                if (change.installed) {
                    if (await version(change.target) !== change.installed) {
                        unresolved.push(change.target);
                        continue;
                    }
                    await fs.unlink(change.target);
                }
                if (change.backup) await install(change.backup, change.target);
            } catch {
                unresolved.push(change.target);
            }
        }
        for (const folder of created.reverse()) await fs.rmdir(folder).catch(() => undefined);
        if (unresolved.length) throw new Error(t('export.restore', { path: work, files: unresolved.join('\n') }));
        throw error;
    } finally {
        if (!unresolved.length) await fs.rm(work, { recursive: true, force: true }).catch(() => undefined);
    }
}
