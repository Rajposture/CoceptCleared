// The app loads the live site, but `cap sync` still requires a web folder with index.html
import fs from 'node:fs';

fs.mkdirSync('out', { recursive: true });
if (!fs.existsSync('out/index.html')) {
  fs.writeFileSync('out/index.html', '<!doctype html><title>ConceptCleared</title>');
}
