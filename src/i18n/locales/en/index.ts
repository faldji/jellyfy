import { common } from './common';
import { detail } from './detail';
import { errors } from './errors';
import { home } from './home';
import { library } from './library';
import { login } from './login';
import { player } from './player';
import { search } from './search';
import { settings } from './settings';
import { shared } from './shared';
import { web } from './web';

export const en = {
  ...common,
  ...detail,
  ...errors,
  ...home,
  ...library,
  ...login,
  ...player,
  ...search,
  ...settings,
  ...shared,
  ...web,
} as const;
