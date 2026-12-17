import * as migration_20261217_172218_initial from './20261217_172218_initial';

export const migrations = [
  {
    up: migration_20261217_172218_initial.up,
    down: migration_20261217_172218_initial.down,
    name: '20261217_172218_initial',
  },
];
