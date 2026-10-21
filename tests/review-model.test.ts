import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorFromTitle, colorFromVariant, modelFromTitle } from '../shared/review-model.ts';

test('model names come from the title, after the brand', () => {
  const cases: [string, string][] = [
    ['ILIFE V2 Robot Vacuum Cleaner, Tangle-Free Suction, White', 'V2'],
    ['ILIFE V5s Max Robot Vacuum, 4000Pa Strong Suction, Gyro Navigation', 'V5s Max'],
    ['ILIFE A30s Plus Robot Vacuum, Self-Emptying Station, 10000Pa Max Suction', 'A30s Plus'],
    ['ILIFE A30 Pro Robot Vacuum and Mop,10000Pa Max Suction, Black', 'A30 Pro'],
    ['ILIFE D90 Cordless Wet Dry Vacuum Cleaner, Vacuum and Mop for Hard Floor', 'D90'],
    ['ILIFE X1000 Household & Commercial Robot Vacuum,10,760 Sq. Ft 20,000Pa', 'X1000'],
    ['E20 Saugroboter ohne Wischfunktion Staubsauger Roboter Schwarz', 'E20'],
    ['S90 Pro Akku Staubsauger Kabellos mit Absaugstation 35kPa/350W/45Min', 'S90 Pro'],
    ['EASINE X1000 Gewerblicher Saugroboter, 20.000 Pa, LiDAR, 3 L', 'X1000'],
    ['ILIFE Cordless Stick Vacuum Cleaner with Auto-Empty System for Pet Hair', ''],
  ];
  for (const [title, model] of cases) assert.equal(modelFromTitle(title), model, title);
});

test('colours come from the end of the title or from the reviews\' variant label, shown in Chinese', () => {
  assert.equal(colorFromTitle('ILIFE V2 Robot Vacuum Cleaner, Tangle-Free Suction, White'), '白色');
  assert.equal(colorFromTitle('ILIFE A30 Pro Robot Vacuum and Mop,10000Pa Max Suction, Black'), '黑色');
  assert.equal(colorFromTitle('E20 Saugroboter ohne Wischfunktion Staubsauger Roboter Schwarz'), '黑色');
  assert.equal(colorFromTitle('ILIFE A30s Plus Robot Vacuum, Self-Emptying Station, 10000Pa Max Suction'), '');
  assert.equal(colorFromVariant('Color: Gray'), '灰色');
  assert.equal(colorFromVariant('Farbe: Weiß'), '白色');
  assert.equal(colorFromVariant('Color: Midnight Blue'), 'Midnight Blue');
  assert.equal(colorFromVariant('Size: Large'), '');
  assert.equal(colorFromVariant('色: ホワイト'), '白色');
  assert.equal(colorFromVariant('色：ブラック'), '黑色');
  assert.equal(colorFromVariant('Color: Dorado'), '金色');
  assert.equal(colorFromVariant('Color: Gris'), '灰色');
  assert.equal(colorFromTitle('ILIFE V5s Plus Robot Aspiradora y Trapeador, Negro'), '黑色');
});
