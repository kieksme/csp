import { createContext, useContext } from 'react';
import {
  createTranslator,
  type Locale,
  type Translate,
} from '@kieksme/csp-sdk';
import { adminMessages } from '../../src/messages.js';

export const translatorFor = (locale: Locale) =>
  createTranslator(locale, [adminMessages]).t;

export const I18nContext = createContext<Translate>((key) => key);
export const useT = () => useContext(I18nContext);
