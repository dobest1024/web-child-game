import test from 'node:test';
import assert from 'node:assert/strict';
import { gameFixture } from './browser-fixture.mjs';

test('melody completion cannot award a different level after a quick switch', async () => {
  const { game, tick } = await gameFixture('melody-hopper', 'MelodyHopperGame');
  for (const note of ['C4', 'D4', 'C4']) game.handleNoteClick(note);
  game.loadLevel(1);
  tick(1000);
  assert.equal(Object.keys(game.progress).length, 0);
  assert.equal(game.currentNoteIndex, 0);
});

test('melody clicks after the last note do not reduce the pending award', async () => {
  const { game, tick } = await gameFixture('melody-hopper', 'MelodyHopperGame');
  for (const note of ['C4', 'D4', 'C4', 'D4']) game.handleNoteClick(note);
  tick(1000);
  assert.equal(game.progress[1], 3);
});

test('gear completion is cancelled on reset and when removing a necessary gear', async () => {
  const { game, tick } = await gameFixture('gear-lab', 'GearLabGame');
  game.placedGears = { p_mid: 'M' };
  game.updateSolution();
  game.resetLevel();
  tick(1000);
  assert.equal(Object.keys(game.progress.stars).length, 0);
  game.placedGears = { p_mid: 'M' };
  game.updateSolution();
  game.placedGears = {};
  game.updateSolution();
  tick(1000);
  assert.equal(Object.keys(game.progress.stars).length, 0);
});

test('color completion is cancelled when switching or moving away from the target', async () => {
  const { game, tick } = await gameFixture('color-lab', 'ColorLabGame');
  game.lightValues = { r: 1, g: 1, b: 0 }; game.updateColor();
  game.loadLevel(1); tick(1000);
  assert.equal(Object.keys(game.progress.stars).length, 0);
  game.lightValues = { r: 0, g: 1, b: 1 }; game.updateColor();
  game.lightValues = { r: 0, g: 0, b: 0 }; game.updateColor(); tick(1000);
  assert.equal(Object.keys(game.progress.stars).length, 0);
});

test('restarting reversi cancels the previous AI response', async () => {
  const { game, tick } = await gameFixture('pet-reversi', 'PetReversiGame');
  game.handlePlayerMove(2, 3);
  assert.equal(game.isThinking, true);
  game.restartGame();
  const board = JSON.stringify(game.board);
  tick(1000);
  assert.equal(JSON.stringify(game.board), board);
  assert.equal(game.currentTurn, 1);
});

test('ludo AI passes an unplayable roll and restarting cancels pending turns', async () => {
  const fixture = await gameFixture('animal-ludo');
  fixture.evaluate('rollDice = () => 1; state.activePlayer = 1; runAiTurn();');
  fixture.tick(900);
  assert.equal(fixture.evaluate('state.activePlayer'), 2);
  fixture.evaluate('initGame()');
  fixture.tick(2000);
  assert.equal(fixture.evaluate('state.activePlayer'), 0);
  assert.equal(fixture.evaluate('state.hasRolled'), false);
});

test('traffic drag retains its captured element and counts one completed drag as one move', async () => {
  const fixture = await gameFixture('traffic-jam');
  const layer = fixture.elements.get('cars-layer');
  const car = layer.children.find(el => el.dataset.id === 'v1');
  car.emit('pointerdown', { clientX: 130, clientY: 70 });
  assert.ok(layer.children.includes(car));
  car.emit('pointermove', { clientX: 130, clientY: 190 });
  car.emit('pointerup');
  assert.equal(fixture.evaluate('cars.find(car => car.id === "v1").row'), 3);
  assert.equal(fixture.evaluate('moves'), 1);
  fixture.elements.get('btn-undo').emit('click');
  assert.equal(fixture.evaluate('cars.find(car => car.id === "v1").row'), 1);
});

test('traffic blocked keys do not pollute undo and open dialogs ignore gameplay keys', async () => {
  const fixture = await gameFixture('traffic-jam');
  fixture.emit('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.equal(fixture.evaluate('history.length'), 0);
  fixture.elements.get('levels-modal').showModal();
  fixture.evaluate('selectedCarId = "v1"');
  fixture.emit('keydown', { key: 'ArrowDown', preventDefault() {} });
  assert.equal(fixture.evaluate('moves'), 0);
});

test('sailing uses a fixed world on a narrow display and compass east reaches the first port', async () => {
  const { game } = await gameFixture('wind-sailor', 'WindSailorGame');
  assert.equal(game.width, 800);
  assert.equal(game.height, 380);
  for (let i = 0; i < 1200 && game.isRunning; i++) game.updatePhysics(1 / 60);
  assert.equal(game.isRunning, false);
  assert.ok(game.progress[1] > 0);
  assert.equal(game.crashCount, 0);
});

test('constellation reset cancels a pending celebration', async () => {
  const fixture = await gameFixture('constellation-quest', 'ConstellationQuestGame');
  const { game, tick } = fixture;
  const lines = fixture.evaluate('CONSTELLATIONS[0].lines');
  game.userEdges = new Set(lines.map(([a, b]) => a < b ? `${a}-${b}` : `${b}-${a}`));
  game.checkVictory();
  game.resetLines();
  tick(1000);
  assert.equal(game.winModal.classList.contains('open'), false);
});

test('keyboard activation of kitchen modal buttons is not intercepted as a chop', async () => {
  const fixture = await gameFixture('rhythm-kitchen', 'RhythmKitchenGame');
  const { game } = fixture;
  let prevented = false;
  game.winModal.classList.add('open');
  fixture.emit('keydown', { key: 'Enter', code: 'Enter', target: fixture.elements.get('btn-replay'), preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
});

test('color sliders count completed adjustments rather than every pointer movement', async () => {
  const { game, elements, tick } = await gameFixture('color-lab', 'ColorLabGame');
  const red = elements.get('slider-r');
  const green = elements.get('slider-g');
  for (const value of [0.1, 0.4, 0.8, 1]) { red.value = value; red.emit('input'); }
  red.emit('change');
  for (const value of [0.2, 0.5, 0.8, 1]) { green.value = value; green.emit('input'); }
  green.emit('change');
  tick(600);
  assert.equal(game.moves, 2);
  assert.equal(game.progress.stars[1], 3);
});
