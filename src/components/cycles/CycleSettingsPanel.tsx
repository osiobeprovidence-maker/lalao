import React, { useState, useEffect, useMemo } from 'react';
import {
  Globe,
  Heart,
  Users,
  UserCheck,
  UserX,
  MessageSquare,
  UserCircle2,
  Link2,
  Clock,
  Search,
  Check,
  X,
} from 'lucide-react';
import { api } from '../../../convex/_generated/api';
import { useLalao } from '../../context/LalaoContext';
import { useSocialBackendQuery } from '../../hooks/useSocialBackendQuery';
import { useBackendMutation } from '../../hooks/useSupabaseBackend';
import { Avatar } from '../common/Avatar';
import type { CycleAudience } from '../../utils/cycleEditorEngine';

interface CycleSettingsPanelProps {
  onSaved?: () => void;
}

export const CycleSettingsPanel: React.FC<CycleSettingsPanelProps> = ({ onSaved }) => {
  const { currentUser, messageContacts, triggerShareToast } = useLalao();

  const { data: settingsData } = useSocialBackendQuery<{
    defaultAudience: CycleAudience;
    closeFriendIds: string[];
    selectedUserIds: string[];
    excludedUserIds: string[];
    allowComments: boolean;
    postToProfile: boolean;
    linkForLinkEnabled: boolean;
    publishingIdentity: string;
  }>(api.social.getDiscoverablePeople, 'getCycleSettings', {}, 0, true);

  const { data: discoverablePeople } = useSocialBackendQuery<any[]>(
    api.social.getDiscoverablePeople,
    'getDiscoverablePeople',
    { limit: 60 },
    0,
    true,
  );

  const updateCycleSettings = useBackendMutation(null, 'app-social', 'updateCycleSettings');

  const [defaultAudience, setDefaultAudience] = useState<CycleAudience>('everyone');
  const [closeFriendIds, setCloseFriendIds] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [excludedUserIds, setExcludedUserIds] = useState<string[]>([]);
  const [allowComments, setAllowComments] = useState(true);
  const [postToProfile, setPostToProfile] = useState(true);
  const [linkForLinkEnabled, setLinkForLinkEnabled] = useState(false);
  const [publishingIdentity, setPublishingIdentity] = useState('personal');
  const [pickerMode, setPickerMode] = useState<'close_friends' | 'selected_users' | 'exclude' | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settingsData) return;
    setDefaultAudience(settingsData.defaultAudience || 'everyone');
    setCloseFriendIds(settingsData.closeFriendIds ?? []);
    setSelectedUserIds(settingsData.selectedUserIds ?? []);
    setExcludedUserIds(settingsData.excludedUserIds ?? []);
    setAllowComments(settingsData.allowComments !== false);
    setPostToProfile(settingsData.postToProfile !== false);
    setLinkForLinkEnabled(Boolean(settingsData.linkForLinkEnabled));
    setPublishingIdentity(settingsData.publishingIdentity || 'personal');
  }, [settingsData]);

  const selectablePeople = useMemo(() => {
    const map = new Map<string, any>();
    for (const u of [...(messageContacts ?? []), ...(discoverablePeople ?? [])]) {
      const uid = String(u?.id || u?._id || '');
      if (uid && uid !== currentUser?.id && !map.has(uid)) {
        map.set(uid, {
          id: uid,
          name: u.name || 'Lalao User',
          username: u.username || 'user',
          avatar: u.avatar || u.avatarUrl || '',
        });
      }
    }
    const list = [...map.values()];
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q),
    );
  }, [messageContacts, discoverablePeople, currentUser?.id, pickerSearch]);

  const toggleUser = (uid: string) => {
    const setter =
      pickerMode === 'close_friends'
        ? setCloseFriendIds
        : pickerMode === 'selected_users'
          ? setSelectedUserIds
          : setExcludedUserIds;
    setter((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateCycleSettings({
        defaultAudience,
        closeFriendIds,
        selectedUserIds,
        excludedUserIds,
        allowComments,
        postToProfile,
        linkForLinkEnabled,
        publishingIdentity,
      });
      triggerShareToast('Cycle settings saved');
      onSaved?.();
    } catch {
      triggerShareToast('Could not save Cycle settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 text-sm">
      {/* Default Audience */}
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-theme-tertiary">
          Default Audience
        </p>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'everyone', label: 'Everyone', icon: Globe },
              { id: 'close_friends', label: 'Close Friends', icon: Heart },
              { id: 'my_contacts', label: 'My Contacts', icon: Users },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = defaultAudience === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDefaultAudience(opt.id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                    : 'bg-theme-surface border-theme-divider text-theme-secondary hover:bg-theme-surface-hover'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Audience Lists (Clean single-row horizontal alignment, no wrapping issues) */}
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-theme-tertiary">
          Audience Lists & Exclusions
        </p>

        {[
          {
            mode: 'close_friends' as const,
            title: 'Close Friends',
            count: closeFriendIds.length,
            icon: Heart,
          },
          {
            mode: 'selected_users' as const,
            title: 'Selected Users',
            count: selectedUserIds.length,
            icon: UserCheck,
          },
          {
            mode: 'exclude' as const,
            title: 'Exclude People',
            count: excludedUserIds.length,
            icon: UserX,
          },
        ].map((row) => {
          const Icon = row.icon;
          return (
            <div
              key={row.mode}
              className="flex items-center justify-between gap-3 rounded-xl border border-theme-divider bg-theme-surface px-3.5 py-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span className="font-semibold text-theme-primary truncate">{row.title}</span>
                {row.count > 0 && (
                  <span className="rounded-full bg-[#2563EB]/15 px-2 py-0.5 text-[11px] font-bold text-[#3B82F6] shrink-0">
                    {row.count}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPickerSearch('');
                  setPickerMode(row.mode);
                }}
                className="shrink-0 whitespace-nowrap rounded-lg border border-theme-divider bg-theme-surface-hover px-3 py-1.5 text-xs font-bold text-theme-primary hover:border-[#2563EB] cursor-pointer"
              >
                Edit List
              </button>
            </div>
          );
        })}
      </div>

      {/* Toggles: Allow Comments, Post to My Profile (default ON), Link-for-Link (default OFF) */}
      <div className="space-y-2.5 border-t border-theme-divider pt-3">
        {[
          {
            label: 'Allow Comments',
            icon: MessageSquare,
            checked: allowComments,
            onToggle: () => setAllowComments((v) => !v),
          },
          {
            label: 'Post to My Profile',
            icon: UserCircle2,
            checked: postToProfile,
            onToggle: () => setPostToProfile((v) => !v),
          },
          {
            label: 'Link-for-Link',
            icon: Link2,
            checked: linkForLinkEnabled,
            onToggle: () => setLinkForLinkEnabled((v) => !v),
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 text-theme-tertiary shrink-0" />
                <span className="text-xs font-semibold text-theme-primary truncate">{item.label}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={item.checked}
                onClick={item.onToggle}
                className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                  item.checked ? 'bg-[#2563EB]' : 'bg-black/20 dark:bg-white/20'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                    item.checked ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          );
        })}

        <div className="flex items-center justify-between text-xs text-theme-tertiary pt-1">
          <span className="flex items-center gap-2">
            <Clock className="w-4 h-4" />
            Cycle Visibility Duration
          </span>
          <span className="font-bold text-theme-primary">24 Hours</span>
        </div>

        <div className="flex items-center justify-between text-xs text-theme-tertiary pt-1">
          <span>Publishing Identity</span>
          <select
            value={publishingIdentity}
            onChange={(e) => setPublishingIdentity(e.target.value)}
            className="rounded-lg border border-theme-divider bg-theme-surface px-2.5 py-1 text-xs font-semibold text-theme-primary"
          >
            <option value="personal">Personal (@{currentUser?.username || 'you'})</option>
          </select>
        </div>
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="w-full py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
      >
        {saving ? 'Saving...' : 'Save Cycle Settings'}
      </button>

      {/* Searchable Multi-Select User Picker Modal */}
      {pickerMode && (
        <div className="fixed inset-0 z-60 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-theme-divider bg-theme-surface overflow-hidden flex flex-col max-h-[75vh]">
            <div className="p-3.5 border-b border-theme-divider flex items-center justify-between">
              <h4 className="text-sm font-bold text-theme-primary">
                {pickerMode === 'close_friends'
                  ? 'Manage Close Friends'
                  : pickerMode === 'selected_users'
                    ? 'Manage Selected Users'
                    : 'Manage Excluded People'}
              </h4>
              <button
                type="button"
                onClick={() => setPickerMode(null)}
                className="p-1.5 rounded-full hover:bg-theme-surface-hover text-theme-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-theme-divider">
              <div className="relative">
                <Search className="w-4 h-4 text-theme-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Search members by name or @username..."
                  className="w-full rounded-xl border border-theme-divider bg-theme-base pl-9 pr-3 py-2 text-xs text-theme-primary focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {selectablePeople.map((u) => {
                const activeIds =
                  pickerMode === 'close_friends'
                    ? closeFriendIds
                    : pickerMode === 'selected_users'
                      ? selectedUserIds
                      : excludedUserIds;
                const checked = activeIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u.id)}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-left cursor-pointer ${
                      checked
                        ? 'bg-[#2563EB]/15 border-[#3B82F6]'
                        : 'bg-theme-base border-theme-divider hover:bg-theme-surface-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={u.avatar} alt={u.name} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-theme-primary truncate">{u.name}</p>
                        <p className="text-[11px] text-theme-tertiary truncate">@{u.username}</p>
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        checked ? 'bg-[#2563EB] border-[#3B82F6] text-white' : 'border-theme-divider'
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
