// node scripts/testes/rodar.js → roda todos os testes desta pasta, um processo para cada
const { readdirSync } = require('fs'), { spawnSync } = require('child_process'), path = require('path');
let ruim = 0;
for (const f of readdirSync(__dirname).filter(f => f.endsWith('.teste.js')).sort()) {
  console.log('\n' + f);
  if (spawnSync(process.execPath, ['--no-warnings', path.join(__dirname, f)], { stdio: 'inherit' }).status) ruim++;
}
console.log(ruim ? `\n${ruim} arquivo(s) com falha` : '\ntudo certo'); process.exitCode = ruim ? 1 : 0;
