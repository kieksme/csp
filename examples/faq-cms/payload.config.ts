import { sqliteAdapter } from '@payloadcms/db-sqlite';
import {
  buildConfig,
  type Access,
  type CollectionConfig,
  type PayloadRequest,
} from 'payload';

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
if (
  !FAQ_CMS_DATABASE_URL?.startsWith('file:') ||
  FAQ_CMS_DATABASE_URL.length <= 5
)
  throw new Error(
    'FAQ_CMS_DATABASE_URL muss auf eine lokale SQLite-Datei zeigen (file:…).',
  );

export default buildConfig({
  secret: PAYLOAD_SECRET,
  admin: { user: users.slug },
  db: sqliteAdapter({ client: { url: FAQ_CMS_DATABASE_URL } }),
  collections: [users, faq],
  graphQL: { disable: true },
  telemetry: false,
  typescript: { autoGenerate: false },
});
