import { resolve } from 'node:path';
import { postgresAdapter } from '@payloadcms/db-postgres';
import {
  buildConfig,
  type Access,
  type CollectionConfig,
  type PayloadRequest,
} from 'payload';
import { cmsOrigin } from './origin';

type Account = PayloadRequest['user'];
const isAdmin = (user: Account) => user?.role === 'admin';
const canEdit = (user: Account) => isAdmin(user) || user?.role === 'editor';
const adminOnly: Access = ({ req }) => isAdmin(req.user);
const editorsOnly: Access = ({ req }) => canEdit(req.user);

const users: CollectionConfig = {
  slug: 'users',
  auth: true,
  access: {
    admin: ({ req }) => canEdit(req.user),
    create: adminOnly,
    read: ({ req }) =>
      isAdmin(req.user) || (req.user ? { id: { equals: req.user.id } } : false),
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: ({ user }) => (user ? 'viewer' : 'admin'),
      options: ['admin', 'editor', 'viewer'],
      access: {
        create: ({ req }) => isAdmin(req.user),
        update: ({ req }) => isAdmin(req.user),
      },
      hooks: {
        beforeValidate: [
          ({ operation, req, value }) =>
            operation === 'create' && !req.user ? 'admin' : value,
        ],
      },
    },
  ],
};

const requiredText = (value: string | null | undefined) =>
  (typeof value === 'string' && value.trim().length > 0) ||
  'Bitte einen Text eingeben.';

const faq: CollectionConfig = {
  slug: 'faq',
  admin: { useAsTitle: 'question' },
  access: {
    create: editorsOnly,
    read: editorsOnly,
    readVersions: editorsOnly,
    update: editorsOnly,
    delete: adminOnly,
  },
  versions: { drafts: true },
  fields: [
    {
      name: 'question',
      label: 'Frage',
      type: 'text',
      required: true,
      validate: requiredText,
    },
    {
      name: 'answer',
      label: 'Antwort (Markdown)',
      type: 'textarea',
      required: true,
      validate: requiredText,
    },
    {
      name: 'category',
      label: 'Kategorie',
      type: 'text',
      required: true,
      validate: requiredText,
    },
    {
      name: 'position',
      label: 'Reihenfolge',
      type: 'number',
      required: true,
      validate: (value: unknown) =>
        (typeof value === 'number' &&
          Number.isSafeInteger(value) &&
          value >= 0) ||
        'Bitte eine nichtnegative ganze Zahl eingeben.',
    },
  ],
};

const { PAYLOAD_SECRET, FAQ_CMS_DATABASE_URL } = process.env;
if (!PAYLOAD_SECRET || PAYLOAD_SECRET.length < 32)
  throw new Error('PAYLOAD_SECRET muss mindestens 32 Zeichen enthalten.');
const database = URL.parse(FAQ_CMS_DATABASE_URL ?? '');
if (
  !database ||
  !['postgres:', 'postgresql:'].includes(database.protocol) ||
  !database.hostname ||
  !database.username ||
  !/^\/csp_faq_[a-z0-9_]{1,55}$/.test(database.pathname) ||
  database.searchParams.has('dbname') ||
  database.searchParams.has('database')
)
  throw new Error(
    'FAQ_CMS_DATABASE_URL benötigt eine PostgreSQL-URL mit Rolle zur eigenen Datenbank csp_faq_<portal>.',
  );
if (process.env.PAYLOAD_DROP_DATABASE === 'true')
  throw new Error('Das Löschen der CMS-Datenbank beim Start ist deaktiviert.');

const origin = cmsOrigin();

export default buildConfig({
  secret: PAYLOAD_SECRET,
  admin: { user: users.slug, importMap: { autoGenerate: false } },
  serverURL: origin,
  csrf: [origin],
  db: postgresAdapter({
    pool: { connectionString: database.href, connectionTimeoutMillis: 5000 },
    migrationDir: resolve('migrations'),
    disableCreateDatabase: true,
    push: false,
  }),
  collections: [users, faq],
  graphQL: { disable: true },
  telemetry: false,
  typescript: { autoGenerate: false },
});
