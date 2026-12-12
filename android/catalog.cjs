const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('../assets/catalog.js', 'utf8');
const characters = vm.runInNewContext(source + '\nDEFAULT_GEMS');
process.stdout.write(JSON.stringify(characters.sort((a,b) => a.name.localeCompare(b.name,'en'))));

const patterns = fs.readFileSync('../assets/preferences.js','utf8');
fs.writeFileSync(process.argv[2], JSON.stringify(vm.runInNewContext(patterns + '\npreferenceRules')));
