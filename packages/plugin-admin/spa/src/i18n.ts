import { createContext, useContext } from 'react';
import {
  createTranslator,
  type Catalogs,
  type Locale,
  type Translate,
} from '@kieksme/csp-sdk';
import { adminMessages } from '../../src/messages.js';

/** `adminMessages` plus the catalogs of the loaded modules (theirs win on a clash of keys). */
export const translatorFor = (locale: Locale, modules: Catalogs[] = []) =>
  createTranslator(locale, [adminMessages, ...modules]).t;

export const I18nContext = createContext<Translate>((key) => key);
export const useT = () => useContext(I18nContext);
