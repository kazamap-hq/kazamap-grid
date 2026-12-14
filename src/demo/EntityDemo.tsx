import React, { useMemo, useRef, useState } from 'react';
import { KazamapGrid } from '../core/KazamapGrid';
import type { ColumnState, GridApi, GridMode, GridRowAction, KazamapColumnDef } from '../types';
import type { GridLocale } from '../core/locales';
import { EMACS_KEY_BINDINGS, VIM_KEY_BINDINGS } from '../core/keyboard';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor' | 'viewer';
  status: 'active' | 'invited' | 'suspended';
  teams: string[];
  /** Alert messages (filtered as a list, rendered by the column's cell) */
  alerts: string[];
  last_login: string | null;
  /** Two-factor authentication (stored as 1 / 0) */
  mfa: 0 | 1 | null;
  note: string | null;
}

const FAMILY = ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez'];
const GIVEN = ['Olivia', 'Liam', 'Emma', 'Noah', 'Ava', 'Ethan', 'Sophia', 'Mason', 'Mia', 'Lucas'];
const TEAMS = ['Emergency Planning', 'Urban Development', 'GIS Platform', 'Public Works', 'Water Utility', 'Communications', 'IT'];
const NOTES = [
  null,
  'Temporary account until the end of the fiscal year',
  null,
  'Contact at our surveying contractor. Allowed to view layers only, with no edit permission. Review this when the contract is renewed',
  null,
  null,
  'Transferring to another department; permissions will be handed over in November',
];
const LONG_NOTE =
  'Works for several departments at once: updates the shelter list for Emergency Planning and fixes zoning boundaries for Urban Development, so needs edit permission on both layers. ' +
  'The dual assignment ends at the start of the next fiscal year; do not remove these permissions before then. Questions go to the IT help desk.';

/** Rows are derived from the index, so the same index always gives the same row */
const createUsers = (count: number): UserRecord[] =>
  Array.from({ length: count }, (_, i) => {
    const status = i % 11 === 4 ? 'suspended' : i % 7 === 3 ? 'invited' : 'active';
    return {
      id: `u${String(i + 1).padStart(4, '0')}`,
      name: `${GIVEN[(i * 7 + 3) % 10]} ${FAMILY[i % 10]}`,
      email: `${FAMILY[i % 10].toLowerCase()}.${i + 1}@example.com`,
      role: i % 13 === 0 ? 'admin' : i % 3 === 0 ? 'editor' : 'viewer',
      status,
      teams: TEAMS.filter((_, t) => (i + t * 3) % 5 === 0 || (i * t) % 17 === 1),
      alerts: [
        ...(status === 'invited' && i % 2 === 1 ? ['Invite expired'] : []),
        ...(i % 9 === 2 ? ['Inactive'] : []),
        ...(i % 3 === 1 && status !== 'invited' ? ['No 2FA'] : []),
      ],
      // Invited users have not logged in yet
      last_login: status === 'invited' ? null : `2026-${String(10 - (i % 4)).padStart(2, '0')}-${String(28 - (i % 27)).padStart(2, '0')}T0${i % 10}:15:00-07:00`,
      mfa: status === 'invited' ? null : i % 3 === 1 ? 0 : 1,
      // Long notes here and there so row heights vary widely
      note: i % 19 === 7 ? LONG_NOTE : NOTES[i % NOTES.length],
    };
  });

const ALERT_COLORS: Record<string, string> = { 'Invite expired': '#fde68a', Inactive: '#e2e8f0', 'No 2FA': '#fecaca' };

const columns: KazamapColumnDef<UserRecord>[] = [
  {
    accessorKey: 'name',
    header: 'User',
    dataType: 'string',
    size: 220,
    floatingFilter: { operator: 'contains' },
    cell: info => <span style={{ fontWeight: 600 }}>{info.getValue() as string}</span>,
    // Second line (email under the name)
    secondary: row => row.email,
  },
  {
    accessorKey: 'role',
    header: 'Role',
    dataType: 'badge',
    size: 110,
    options: ['admin', 'editor', 'viewer'],
    colors: { admin: '#7c3aed', editor: '#2563eb', viewer: '#64748b' },
    floatingFilter: { distinct: true },
  },
  {
    accessorKey: 'status',
    header: 'Status',
    dataType: 'badge',
    size: 110,
    options: ['active', 'invited', 'suspended'],
    colors: { active: '#10b981', invited: '#f59e0b', suspended: '#ef4444' },
    floatingFilter: { distinct: true },
  },
  {
    accessorKey: 'teams',
    header: 'Teams',
    dataType: 'list',
    size: 200,
    // Tags that do not fit wrap and make the row taller
    wrap: true,
  },
  {
    accessorKey: 'alerts',
    header: 'Alerts',
    // Filters like a list (rows containing any of the selected messages). The custom cell replaces the list's tag rendering
    dataType: 'list',
    size: 200,
    wrap: true,
    cell: info => (
      <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '4px' }}>
        {(info.getValue() as string[]).map(a => (
          <span key={a} style={{ padding: '0 6px', borderRadius: '9px', fontSize: '11px', color: '#1f2937', background: ALERT_COLORS[a] ?? '#e2e8f0' }}>
            {a}
          </span>
        ))}
      </span>
    ),
  },
  {
    accessorKey: 'last_login',
    header: 'Last login',
    dataType: 'date',
    size: 150,
    // Filter down to the minute
    floatingFilter: { withTime: true },
  },
  {
    accessorKey: 'mfa',
    header: '2FA',
    dataType: 'boolean',
    size: 110,
    editable: true,
    nullable: true,
    // Data is 1 / 0, and edited values are written back as 1 / 0
    booleanValues: { true: 1, false: 0 },
    booleanLabels: { true: 'On', false: 'Off' },
  },
  {
    accessorKey: 'note',
    header: 'Notes',
    size: 230,
    editable: true,
    nullable: true,
    wrap: true,
  },
];

const DEFAULTS_KEY = 'kazamap-grid-demo:entity-column-state';

const control: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '6px' };

export const EntityDemo: React.FC<{ locale: GridLocale; buttonStyle: React.CSSProperties; onToast: (msg: string) => void }> = ({ locale, buttonStyle, onToast }) => {
  const [users, setUsers] = useState(() => createUsers(300));
  const [mode, setMode] = useState<GridMode>('entity');
  const [selectionMode, setSelectionMode] = useState<'single' | 'multiple' | false>('multiple');
  const [selectOnRowClick, setSelectOnRowClick] = useState(false);
  const [virtualized, setVirtualized] = useState(true);
  // Key bindings (presets that add vim / Emacs keys to the defaults)
  const [keys, setKeys] = useState<'default' | 'vim' | 'emacs'>('default');
  const [saved, setSaved] = useState<string | null>(() => localStorage.getItem(DEFAULTS_KEY));
  const gridApi = useRef<GridApi>(null);

  // Fine to recreate on every render (the grid keeps the actions in a ref and does not rebuild columns)
  const rowActions: GridRowAction<UserRecord>[] = [
    { id: 'edit', label: 'Edit', icon: '✏️', onClick: row => onToast(`✏️ Edit ${row.name}`) },
    {
      id: 'resend',
      label: 'Resend invite',
      // Only shown on invited rows
      hidden: row => row.status !== 'invited',
      onClick: row => onToast(`📨 Resent the invite to ${row.email}`),
    },
    // Only in the row context menu, not as a button in the column
    { id: 'copy-email', label: 'Copy email address', menuOnly: true, shortcut: 'Mod+Shift+C', onClick: row => onToast(`📋 Copied ${row.email}`) },
    {
      id: 'suspend',
      label: 'Suspend',
      menuOnly: true,
      disabled: row => row.status !== 'active' || row.role === 'admin',
      onClick: row => onToast(`⏸ Suspended ${row.name}`),
    },
    {
      id: 'delete',
      label: 'Delete',
      icon: '🗑',
      danger: true,
      // Deletes the row of the focused cell (Delete alone clears the cell)
      // Also dd with the vim keys
      shortcut: ['Mod+Delete', 'Mod+Backspace', ...(keys === 'vim' ? ['d d'] : [])],
      // Admins cannot be deleted
      disabled: row => row.role === 'admin',
      onClick: (row, rowId) => {
        setUsers(us => us.filter(u => u.id !== rowId));
        onToast(`🗑 Deleted ${row.name}`);
      },
    },
  ];

  const initialColumnState = useMemo<Partial<ColumnState> | undefined>(() => {
    try {
      return saved ? JSON.parse(saved) : undefined;
    } catch {
      return undefined;
    }
    // Read only on the first render
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <h2 style={{ fontSize: '15px', fontWeight: 800 }}>Entity Mode (admin list)</h2>

      <div style={{ height: '460px', width: '100%' }}>
        <KazamapGrid
          apiRef={gridApi}
          mode={mode}
          data={users}
          columns={columns}
          getRowId={row => row.id}
          rowActions={rowActions}
          // Items added to the header context menu (system columns have no menu at all)
          headerMenuActions={[
            { id: 'rename', label: 'Rename', icon: '✏️', onClick: columnId => onToast(`✏️ Rename column ${columnId}`) },
            { id: 'about', label: 'About this column', hidden: columnId => columnId !== 'alerts', onClick: () => onToast('ℹ️ The Alerts column draws its own chips with cell') },
          ]}
          rowSelection={selectionMode}
          selectOnRowClick={selectOnRowClick}
          virtualized={virtualized}
          keyBindings={keys === 'vim' ? VIM_KEY_BINDINGS : keys === 'emacs' ? EMACS_KEY_BINDINGS : undefined}
          locale={locale}
          initialColumnState={initialColumnState}
          onSaveDefaults={state => {
            const json = JSON.stringify(state);
            localStorage.setItem(DEFAULTS_KEY, json);
            setSaved(json);
            onToast('📌 Saved the column settings of the user list');
          }}
        />
      </div>

      <div style={{ fontSize: '12px', color: 'var(--kz-grid-text-muted)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px' }}>
        <label style={control}>
          Mode
          <select value={mode} onChange={e => setMode(e.target.value as GridMode)}>
            <option value="entity">entity</option>
            <option value="sheet">sheet (row actions always shown)</option>
          </select>
        </label>
        <label style={control}>
          Row selection
          <select value={String(selectionMode)} onChange={e => setSelectionMode(e.target.value === 'false' ? false : (e.target.value as 'single' | 'multiple'))}>
            <option value="multiple">multiple</option>
            <option value="single">single</option>
            <option value="false">none</option>
          </select>
        </label>
        <label style={control}>
          <input type="checkbox" checked={selectOnRowClick} disabled={selectionMode !== 'multiple'} onChange={e => setSelectOnRowClick(e.target.checked)} />
          Select on row click (multiple)
        </label>
        <label style={control}>
          <input type="checkbox" checked={virtualized} onChange={e => setVirtualized(e.target.checked)} />
          Virtual scrolling
        </label>
        <label style={control}>
          Keys
          <select value={keys} onChange={e => setKeys(e.target.value as 'default' | 'vim' | 'emacs')}>
            <option value="default">Default</option>
            <option value="vim">vim (h j k l, gg G, 0 $, i, dd to delete)</option>
            <option value="emacs">Emacs (Ctrl+n p f b a e)</option>
          </select>
        </label>
        <button style={buttonStyle} onClick={() => gridApi.current?.scrollToRow('u0200')}>
          Scroll to u0200
        </button>
        <button style={buttonStyle} onClick={() => gridApi.current?.focusCell('u0010', 'note')}>
          Focus u0010's notes
        </button>
        <span>{users.length} users</span>
        <span style={{ fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '480px' }}>Saved defaults: {saved ?? 'none'}</span>
      </div>
    </div>
  );
};
