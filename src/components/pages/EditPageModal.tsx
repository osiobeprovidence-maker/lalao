import React, { useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Image as ImageIcon,
  MapPin,
  Globe,
  Phone,
  Mail,
  Clock,
  Check,
  Building2,
} from 'lucide-react';
import { Page } from '../../types';
import { useLalao } from '../../context/LalaoContext';
import { uploadImageToCloudinary, uploadImageWithFallback } from '../../lib/cloudinary';

import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { useBackendMutation, useBackendQuery } from "../../hooks/useSupabaseBackend";

interface EditPageModalProps {
  page: Page;
  isOpen: boolean;
  onClose: () => void;
}

const PRESET_COVERS = [
  'https://images.unsplash.com/photo-1531482615713-2afd69097998?w=1200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1511578314322-379afb476865?w=1200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=1200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=1200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=1200&auto=format&fit=crop&q=80',
];

const PRESET_AVATARS = [
  'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=400&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=400&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400&auto=format&fit=crop&q=80',
];

const CATEGORIES = [
  'Housing & Accommodation',
  'Community Organization',
  'Student Organization',
  'Non-Profit / NGO',
  'Community & Hub',
  'Creative Studio',
  'Esports & Gaming',
  'Tech & Startup',
  'Sports Club',
  'Education & Training',
  'Fashion & Apparel',
  'Food & Dining',
  'Music & Entertainment',
  'Retail Store',
];

export const EditPageModal: React.FC<EditPageModalProps> = ({
  page,
  isOpen,
  onClose,
}) => {
  const { updatePage, generateCloudinarySignature, triggerShareToast } = useLalao();

  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'profile' | 'locations'>('profile');

  // Queries & Mutations for Locations
  const locations = useBackendQuery<any[]>(api.pages.getPageLocations, 'app-social', 'getPageLocations', { pageId: page.id }) || [];
  const addLocation = useBackendMutation(api.pages.addPageLocation, 'app-social', 'addPageLocation');
  const generateUploadUrlMutation = useBackendMutation(null, 'app-social', 'generateUploadUrl');
  const resolveStorageUrlMutation = useBackendMutation(null, 'app-social', 'resolveStorageUrl');
  const generateConvexUploadUrl = async () => generateUploadUrlMutation({});
  const resolveStorageUrl = async (args: any) => resolveStorageUrlMutation(args);
  const removeLocation = useBackendMutation(api.pages.removePageLocation, 'app-social', 'removePageLocation');

  const [name, setName] = useState(page.name);
  const [username, setUsername] = useState(page.username);
  const [type, setType] = useState<'business' | 'organization' | 'club' | 'community'>(
    page.type || (page.username === 'roomy' ? 'organization' : 'business')
  );
  const [badge, setBadge] = useState<'BIZ' | 'ORG' | 'CLUB' | 'COMMUNITY'>(
    page.badge || (page.username === 'roomy' || page.type === 'organization' ? 'ORG' : 'BIZ')
  );
  const [category, setCategory] = useState(page.category || (page.username === 'roomy' ? 'Housing & Accommodation' : 'Community & Hub'));
  const [description, setDescription] = useState(page.description);
  const [location, setLocation] = useState(page.location || '');
  
  // Global Business Fields
  const [globalDiscoveryStatus, setGlobalDiscoveryStatus] = useState<"global" | "national" | "regional" | "local">(page.globalDiscoveryStatus || "global");
  const [serviceAreas, setServiceAreas] = useState<string>(page.serviceAreas?.join(', ') || '');
  const [isOnlineBusiness, setIsOnlineBusiness] = useState(page.isOnlineBusiness || false);

  const [coverImage, setCoverImage] = useState(page.coverImage);
  const [avatar, setAvatar] = useState(page.avatar);

  // About Info fields
  const [address, setAddress] = useState(page.aboutInfo?.address || '');
  const [phone, setPhone] = useState(page.aboutInfo?.phone || '');
  const [email, setEmail] = useState(page.aboutInfo?.email || '');
  const [website, setWebsite] = useState(page.aboutInfo?.website || '');
  const [hours, setHours] = useState(page.aboutInfo?.hours || '');

  const [showCoverSelector, setShowCoverSelector] = useState(false);
  const [showAvatarSelector, setShowAvatarSelector] = useState(false);
  const [coverImageFile, setCoverImageFile] = useState<File | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    try {
      setIsSaving(true);
      let finalCoverImage = coverImage;
      let finalAvatar = avatar;

      if (page.username === 'roomy') {
        finalCoverImage = page.coverImage;
        finalAvatar = page.avatar;
      } else {
        if (coverImageFile) {
          finalCoverImage = await uploadImageWithFallback(
            coverImageFile,
            'pages',
            generateCloudinarySignature,
            generateConvexUploadUrl,
            resolveStorageUrl
          );
        }
        
        if (avatarFile) {
          finalAvatar = await uploadImageWithFallback(
            avatarFile,
            'pages',
            generateCloudinarySignature,
            generateConvexUploadUrl,
            resolveStorageUrl
          );
        }
      }

      await updatePage(page.id, {
        name: name.trim(),
        username: username.trim().replace('@', ''),
        type,
        badge,
        category,
        description: description.trim(),
        location: location.trim(),
        globalDiscoveryStatus,
        serviceAreas: serviceAreas.split(',').map(s => s.trim()).filter(Boolean),
        isOnlineBusiness,
        coverImage: finalCoverImage,
        avatar: finalAvatar,
        aboutInfo: {
          address: address.trim(),
          phone: phone.trim(),
          email: email.trim(),
          website: website.trim().replace(/^https?:\/\//, ''),
          hours: hours.trim(),
        },
      });

      onClose();
    } catch (error) {
      console.error("Failed to save page:", error);
      triggerShareToast("Failed to save changes. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCustomCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setCoverImage(url);
      setCoverImageFile(file);
      setShowCoverSelector(false);
    }
  };

  const handleCustomAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setAvatar(url);
      setAvatarFile(file);
      setShowAvatarSelector(false);
    }
  };

  return (
    <div className="absolute inset-0 z-50 bg-theme-surface overflow-y-auto flex flex-col animate-in fade-in slide-in-from-right-4 duration-250">
      {/* Top Sticky App Bar */}
      <div className="sticky top-0 bg-theme-surface/95 backdrop-blur-md border-b border-theme-divider-light px-4 py-3 sm:px-6 flex items-center justify-between z-20 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="p-2 -ml-2 rounded-full hover:bg-theme-surface-hover text-theme-primary transition-colors cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h3 className="text-base font-black text-theme-primary">Edit Page Profile</h3>
            <p className="text-xs text-theme-tertiary font-medium truncate max-w-[180px] sm:max-w-md">
              @{page.username} · Manage branding & contact details
            </p>
          </div>
        </div>

        {activeTab === 'profile' && (
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-[#5E43F3] text-white text-xs font-bold hover:bg-[#4E34E0] disabled:opacity-50 shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            {isSaving ? (
              <div className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
            ) : (
              <Check className="w-4 h-4 stroke-[2.5]" />
            )}
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="border-b border-theme-divider-light px-4 sm:px-6 sticky top-[60px] bg-theme-surface/95 backdrop-blur-md z-10 shrink-0 flex gap-4">
        <button
          onClick={() => setActiveTab('profile')}
          className={`py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'profile'
              ? 'border-[#5E43F3] text-[#5E43F3]'
              : 'border-transparent text-theme-tertiary hover:text-theme-primary'
          }`}
        >
          Profile Details
        </button>
        <button
          onClick={() => setActiveTab('locations')}
          className={`py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'locations'
              ? 'border-[#5E43F3] text-[#5E43F3]'
              : 'border-transparent text-theme-tertiary hover:text-theme-primary'
          }`}
        >
          Branches & Locations
        </button>
      </div>

      {/* Page Content Container */}
      <div className="w-full max-w-2xl mx-auto p-4 sm:p-6 pb-24 flex-1">
        {activeTab === 'profile' ? (
        <form onSubmit={handleSave} className="space-y-6">
          {/* Visual Branding Section: Controlled by Super Admin for Roomy */}
          {page.username === 'roomy' ? (
            <div className="bg-theme-base/80 p-4 sm:p-5 rounded-2xl border border-theme-divider-light space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black uppercase tracking-wider text-theme-tertiary block">
                  Visual Branding
                </label>
                <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-[#5E43F3]/10 text-[#5E43F3] border border-[#5E43F3]/20">
                  Controlled by Super Admin
                </span>
              </div>
              
              <div className="relative h-28 sm:h-36 rounded-xl overflow-hidden bg-theme-inverse border border-theme-divider">
                {page.coverImage ? (
                  <img
                    src={page.coverImage}
                    alt="Roomy Cover"
                    className="w-full h-full object-cover opacity-90"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-theme-tertiary">
                    No cover image configured
                  </div>
                )}
                <div className="absolute bottom-2 left-3 flex items-center gap-2">
                  <div className="w-10 h-10 rounded-full border-2 border-white overflow-hidden bg-theme-surface shadow-md">
                    {page.avatar ? (
                      <img src={page.avatar} alt="Roomy Avatar" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-[#5E43F3] flex items-center justify-center text-white text-xs font-bold">R</div>
                    )}
                  </div>
                  <span className="text-xs font-bold text-white drop-shadow-md">Roomy Cover & Profile</span>
                </div>
              </div>
              <p className="text-xs text-theme-tertiary">
                The cover image and profile photo for Roomy are configured globally by Super Admin.
              </p>
            </div>
          ) : (
            <div className="bg-theme-base/80 p-4 sm:p-5 rounded-2xl border border-theme-divider-light space-y-4">
              <label className="text-xs font-black uppercase tracking-wider text-theme-tertiary block">
                Visual Branding
              </label>
              
              {/* Cover Image Container */}
              <div className="relative h-44 sm:h-52 rounded-2xl overflow-hidden bg-theme-inverse border border-theme-divider group">
                <img
                  src={coverImage}
                  alt="Page Cover Preview"
                  className="w-full h-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCoverSelector(!showCoverSelector)}
                    className="px-3.5 py-2 rounded-full bg-theme-surface/90 hover:bg-theme-surface text-theme-primary text-xs font-bold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#5E43F3]" />
                    <span>Choose Cover</span>
                  </button>
                  <label className="px-3.5 py-2 rounded-full bg-black/70 hover:bg-theme-inverse text-theme-text-inverse text-xs font-bold flex items-center gap-1.5 shadow-md transition-all cursor-pointer">
                    <Camera className="w-3.5 h-3.5" />
                    <span>Upload File</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleCustomCoverUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Cover Presets Dropdown Tray */}
              {showCoverSelector && (
                <div className="p-3 bg-theme-surface rounded-xl border border-theme-divider animate-in fade-in">
                  <p className="text-[11px] font-bold text-theme-tertiary mb-2">Select a preset cover banner:</p>
                  <div className="grid grid-cols-3 gap-2">
                    {PRESET_COVERS.map((url, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setCoverImage(url);
                          setCoverImageFile(null);
                          setShowCoverSelector(false);
                        }}
                        className={`relative h-14 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                          coverImage === url ? 'border-[#5E43F3] scale-[1.02]' : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img src={url} alt={`Preset ${i}`} className="w-full h-full object-cover" />
                        {coverImage === url && (
                          <div className="absolute top-1 right-1 w-4 h-4 bg-[#5E43F3] text-white rounded-full flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Avatar Preview & Changer */}
              <div className="flex items-center gap-4 pt-2">
                <div className="relative group shrink-0">
                  <img
                    src={avatar}
                    alt="Page Avatar Preview"
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover ring-4 ring-white shadow-md bg-theme-surface-hover"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAvatarSelector(!showAvatarSelector)}
                    className="absolute inset-0 bg-black/50 rounded-full flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    title="Change avatar"
                  >
                    <Camera className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAvatarSelector(!showAvatarSelector)}
                      className="text-xs font-bold text-[#5E43F3] hover:underline cursor-pointer"
                    >
                      Select Avatar Preset
                    </button>
                    <span className="text-theme-tertiary">·</span>
                    <label className="text-xs font-bold text-theme-secondary hover:text-theme-primary cursor-pointer">
                      Upload Custom
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleCustomAvatarUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <p className="text-[11px] text-theme-tertiary">
                    Recommended: 400x400px square logo or photo
                  </p>
                </div>
              </div>

              {/* Avatar Presets */}
              {showAvatarSelector && (
                <div className="p-3 bg-theme-surface rounded-xl border border-theme-divider animate-in fade-in flex items-center gap-2 overflow-x-auto">
                  {PRESET_AVATARS.map((url, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setAvatar(url);
                        setAvatarFile(null);
                        setShowAvatarSelector(false);
                      }}
                      className={`relative w-12 h-12 rounded-full overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                        avatar === url ? 'border-[#5E43F3] ring-2 ring-[#5E43F3]/20' : 'border-theme-divider opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img src={url} alt={`Avatar preset ${i}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Core Info */}
          <div className="space-y-4">
            <label className="text-xs font-black uppercase tracking-wider text-theme-tertiary block">
              {type === 'organization' ? 'Organization Details' : 'Basic Details'}
            </label>

            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">
                {type === 'organization' ? 'Organization Name *' : 'Page Name *'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder={type === 'organization' ? 'e.g. Roomy' : 'e.g. Delta Creators Lab'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-theme-divider text-sm font-semibold text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Profile Type
                </label>
                <select
                  value={type}
                  onChange={(e) => {
                    const nextType = e.target.value as any;
                    setType(nextType);
                    if (nextType === 'organization') setBadge('ORG');
                    else if (nextType === 'business') setBadge('BIZ');
                    else if (nextType === 'club') setBadge('CLUB');
                    else if (nextType === 'community') setBadge('COMMUNITY');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-theme-divider text-sm font-semibold text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3] bg-theme-surface"
                >
                  <option value="organization">Organization</option>
                  <option value="community">Community</option>
                  <option value="club">Club</option>
                  <option value="business">Business</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Username Handle *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-2.5 text-sm text-theme-tertiary font-semibold">@</span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                    required
                    placeholder="roomy"
                    className="w-full pl-8 pr-3.5 py-2.5 rounded-xl border border-theme-divider text-sm font-semibold text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-theme-divider text-sm font-semibold text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3] bg-theme-surface"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">
                About / Bio Description
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Tell your audience who you are, what you do, and what they can discover here..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">
                Primary City / Base Location
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-theme-tertiary absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Asaba, Delta State"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Discovery Visibility
                </label>
                <select
                  value={globalDiscoveryStatus}
                  onChange={(e) => setGlobalDiscoveryStatus(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-theme-divider text-sm font-semibold text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3] bg-theme-surface"
                >
                  <option value="global">Global (Worldwide)</option>
                  <option value="national">National</option>
                  <option value="regional">Regional</option>
                  <option value="local">Local Only (Nearby)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Service Areas (Comma separated)
                </label>
                <input
                  type="text"
                  value={serviceAreas}
                  onChange={(e) => setServiceAreas(e.target.value)}
                  placeholder="e.g. Lagos, Abuja, London"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 mt-2">
              <input
                type="checkbox"
                id="isOnlineBusiness"
                checked={isOnlineBusiness}
                onChange={(e) => setIsOnlineBusiness(e.target.checked)}
                className="w-4 h-4 rounded border-theme-divider-strong text-[#5E43F3] focus:ring-[#5E43F3]"
              />
              <label htmlFor="isOnlineBusiness" className="text-sm font-semibold text-theme-secondary">
                This is an online business (operates remotely)
              </label>
            </div>
          </div>

          {/* Contact & Physical Details Section */}
          <div className="space-y-4 pt-2">
            <label className="text-xs font-black uppercase tracking-wider text-theme-tertiary block">
              Contact & Business Info
            </label>

            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">
                Physical Street Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g. 14 Okpanam Road, GRA Phase 1"
                className="w-full px-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Phone / WhatsApp
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-theme-tertiary absolute left-3.5 top-3" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+234 803 123 4567"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Inquiry Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-theme-tertiary absolute left-3.5 top-3" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contact@page.com"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Website
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-theme-tertiary absolute left-3.5 top-3" />
                  <input
                    type="text"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="deltacreators.africa"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-theme-secondary block mb-1">
                  Operating Hours
                </label>
                <div className="relative">
                  <Clock className="w-4 h-4 text-theme-tertiary absolute left-3.5 top-3" />
                  <input
                    type="text"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    placeholder="Mon - Fri: 8:00 AM - 8:00 PM"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-theme-divider text-sm text-theme-primary focus:outline-none focus:ring-2 focus:ring-[#5E43F3]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Actions */}
          <div className="pt-6 border-t border-theme-divider-light flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl border border-theme-divider text-xs font-bold text-theme-secondary hover:bg-theme-base transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-[#5E43F3] text-white text-xs font-bold hover:bg-[#4E34E0] shadow-md shadow-[#5E43F3]/25 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>Save Changes</span>
            </button>
          </div>
        </form>
        ) : (
          <LocationsManager 
            pageId={page.id} 
            locations={locations} 
            addLocation={addLocation} 
            removeLocation={removeLocation} 
            triggerShareToast={triggerShareToast} 
          />
        )}
      </div>
    </div>
  );
};

const LocationsManager = ({ pageId, locations, addLocation, removeLocation, triggerShareToast }: any) => {
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [locationStr, setLocationStr] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [hours, setHours] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !locationStr.trim()) return;

    try {
      setSubmitting(true);
      await addLocation({
        pageId,
        name: name.trim(),
        location: locationStr.trim(),
        address: address.trim() || undefined,
        phone: phone.trim() || undefined,
        hours: hours.trim() || undefined,
        isPrimary,
      });
      setIsAdding(false);
      setName('');
      setLocationStr('');
      setAddress('');
      setPhone('');
      setHours('');
      setIsPrimary(false);
      triggerShareToast("Location added successfully");
    } catch (error) {
      console.error(error);
      triggerShareToast("Failed to add location");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (id: string) => {
    if (!confirm("Are you sure you want to remove this location?")) return;
    try {
      await removeLocation({ locationId: id as any });
      triggerShareToast("Location removed");
    } catch (error) {
      triggerShareToast("Failed to remove location");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-sm font-bold text-theme-primary">Business Locations</h4>
          <p className="text-xs text-theme-tertiary mt-0.5">Manage physical branches for your business.</p>
        </div>
        {!isAdding && (
          <button
            onClick={() => setIsAdding(true)}
            className="px-3.5 py-2 rounded-xl bg-theme-inverse text-theme-text-inverse text-xs font-bold hover:bg-theme-inverse transition-colors"
          >
            Add Branch
          </button>
        )}
      </div>

      {isAdding && (
        <form onSubmit={handleAdd} className="bg-theme-base border border-theme-divider rounded-2xl p-4 sm:p-5 space-y-4 animate-in fade-in zoom-in-95">
          <h5 className="text-xs font-black uppercase tracking-wider text-theme-tertiary">New Branch Details</h5>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">Branch Name *</label>
              <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Lagos HQ" required className="w-full px-3 py-2 rounded-lg border border-theme-divider text-sm focus:outline-none focus:border-[#5E43F3]" />
            </div>
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">City / Region *</label>
              <input type="text" value={locationStr} onChange={e => setLocationStr(e.target.value)} placeholder="e.g. Lagos, Nigeria" required className="w-full px-3 py-2 rounded-lg border border-theme-divider text-sm focus:outline-none focus:border-[#5E43F3]" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-theme-secondary block mb-1">Street Address</label>
              <input type="text" value={address} onChange={e => setAddress(e.target.value)} placeholder="e.g. 123 Business Way" className="w-full px-3 py-2 rounded-lg border border-theme-divider text-sm focus:outline-none focus:border-[#5E43F3]" />
            </div>
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">Phone Number</label>
              <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+234..." className="w-full px-3 py-2 rounded-lg border border-theme-divider text-sm focus:outline-none focus:border-[#5E43F3]" />
            </div>
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">Operating Hours</label>
              <input type="text" value={hours} onChange={e => setHours(e.target.value)} placeholder="e.g. 9 AM - 5 PM" className="w-full px-3 py-2 rounded-lg border border-theme-divider text-sm focus:outline-none focus:border-[#5E43F3]" />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <input type="checkbox" id="isPrimaryBranch" checked={isPrimary} onChange={e => setIsPrimary(e.target.checked)} className="w-4 h-4 rounded text-[#5E43F3]" />
            <label htmlFor="isPrimaryBranch" className="text-sm font-semibold text-theme-secondary">This is the primary headquarters</label>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <button type="button" onClick={() => setIsAdding(false)} className="px-4 py-2 rounded-lg text-xs font-bold text-theme-secondary hover:bg-theme-surface-active">Cancel</button>
            <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#5E43F3] text-white text-xs font-bold hover:bg-[#4E34E0] disabled:opacity-50">
              {submitting ? 'Saving...' : 'Save Branch'}
            </button>
          </div>
        </form>
      )}

      {locations.length === 0 && !isAdding ? (
        <div className="text-center py-12 bg-theme-base rounded-2xl border border-theme-divider-light">
          <Building2 className="w-8 h-8 text-theme-tertiary mx-auto mb-3" />
          <p className="text-sm text-theme-tertiary font-medium">No physical branches added yet.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {locations.map((loc: any) => (
            <div key={loc._id} className="bg-theme-surface border border-theme-divider rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <h6 className="font-bold text-theme-primary">{loc.name}</h6>
                  {loc.isPrimary && <span className="px-2 py-0.5 rounded text-[10px] font-black bg-[#5E43F3]/10 text-[#5E43F3] uppercase tracking-wider">Primary HQ</span>}
                </div>
                <div className="flex flex-col gap-0.5 text-xs text-theme-tertiary">
                  <span className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5" /> {loc.address ? `${loc.address}, ${loc.location}` : loc.location}</span>
                  {loc.hours && <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> {loc.hours}</span>}
                  {loc.phone && <span className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> {loc.phone}</span>}
                </div>
              </div>
              <button onClick={() => handleRemove(loc._id)} className="text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg transition-colors shrink-0">
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
