/* exported FileSearch */
'use strict';

const { Gio, GLib } = imports.gi;

const MAX_DEPTH = 8;
const MAX_CANDIDATES = 300;
const TIME_LIMIT = 4; // seconds
const SKIPPED_FOLDERS = ['node_modules', '__pycache__', 'snap'];

function escapeGlob(text) {
    return text.replace(/[\\*?[\]]/g, '\\$&');
}

/**
 * Finds files by name in the home folder. The walk runs in a separate `find`
 * process, so a large home folder cannot make the desktop stutter.
 */
var FileSearch = class {
    constructor() {
        this._process = null;
        this._timeoutId = 0;
    }

    cancel() {
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = 0;
        this._process?.force_exit();
        this._process = null;
    }

    /**
     * @param {string[]} terms - all of them must be in the file name
     * @param {number} limit - most results to return
     * @param {Function} callback - gets [{ path, name, isFolder }], best first;
     *     not called for a cancelled search
     */
    search(terms, limit, callback) {
        this.cancel();

        const skipped = SKIPPED_FOLDERS.flatMap(name => ['-o', '-name', name]);
        const argv = [
            'find', GLib.get_home_dir(), '-xdev',
            '-mindepth', '1', '-maxdepth', `${MAX_DEPTH}`,
            '(', '-name', '.*', ...skipped, ')', '-prune', '-o',
            ...terms.flatMap(term => ['-iname', `*${escapeGlob(term)}*`]),
            '-printf', '%y\\t%T@\\t%p\\n',
        ];

        let process;
        try {
            process = Gio.Subprocess.new(argv,
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
            logError(e, 'GMac: could not search files');
            callback([]);
            return;
        }

        this._process = process;
        this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TIME_LIMIT, () => {
            this._timeoutId = 0;
            process.force_exit(); // what was found so far is still used
            return GLib.SOURCE_REMOVE;
        });

        const stream = new Gio.DataInputStream({
            base_stream: process.get_stdout_pipe(),
        });
        const found = [];

        const finish = () => {
            stream.close_async(GLib.PRIORITY_DEFAULT, null, null);
            if (this._process !== process)
                return;
            this.cancel();
            callback(this._rank(found, terms).slice(0, limit));
        };

        const readNext = () => {
            stream.read_line_async(GLib.PRIORITY_DEFAULT, null, (_stream, result) => {
                let line = null;
                try {
                    [line] = stream.read_line_finish_utf8(result);
                } catch (e) {
                    // A file name that is not UTF-8; the rest is still fine.
                    if (this._process === process) {
                        readNext();
                        return;
                    }
                }

                if (this._process !== process || line === null ||
                    found.length >= MAX_CANDIDATES) {
                    finish();
                    return;
                }

                const [type, modified, ...rest] = line.split('\t');
                const path = rest.join('\t');
                if (path.startsWith('/')) {
                    found.push({
                        path,
                        name: GLib.path_get_basename(path),
                        isFolder: type === 'd',
                        modified: parseFloat(modified) || 0,
                    });
                }
                readNext();
            });
        };
        readNext();
    }

    _rank(files, terms) {
        const query = terms.join(' ').toLowerCase();
        const score = file => {
            const name = file.name.toLowerCase();
            if (name === query || name.replace(/\.[^.]+$/, '') === query)
                return 0;
            if (name.startsWith(terms[0].toLowerCase()))
                return 1;
            return 2;
        };
        return files
            .map(file => ({ file, score: score(file) }))
            .sort((a, b) => a.score - b.score || b.file.modified - a.file.modified)
            .map(({ file }) => file);
    }
};
