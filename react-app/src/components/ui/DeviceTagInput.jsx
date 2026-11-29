import { useState } from 'react';
import { Plus, X, AlertCircle, Info } from 'lucide-react';
import {
  MAX_DEVICE_ITEMS,
  parseDeviceEntryInput,
  findDuplicateDeviceIndex,
} from '../../utils/deviceItems';

export default function DeviceTagInput({
  id = 'device-tag-input',
  label = 'Device Details & Quantity',
  devices = [],
  onChange,
  error,
  required = true,
  legacyOriginalSummary = '',
}) {
  const [draft, setDraft] = useState('');
  const [inputError, setInputError] = useState(null);
  const [duplicateCandidate, setDuplicateCandidate] = useState(null);

  const clearLocalFeedback = () => {
    if (inputError) setInputError(null);
    if (duplicateCandidate) setDuplicateCandidate(null);
  };

  const handleAddDevice = () => {
    clearLocalFeedback();

    if (devices.length >= MAX_DEVICE_ITEMS) {
      setInputError(`You can add up to ${MAX_DEVICE_ITEMS} distinct devices per request.`);
      return;
    }

    const parsed = parseDeviceEntryInput(draft);
    if (!parsed.ok) {
      setInputError(parsed.error);
      return;
    }

    const existingIdx = findDuplicateDeviceIndex(devices, parsed.item.name);
    if (existingIdx >= 0) {
      const existing = devices[existingIdx];
      setDuplicateCandidate({
        index: existingIdx,
        existingName: existing.name,
        existingQuantity: existing.quantity,
        nextQuantity: parsed.item.quantity,
      });
      setInputError(
        `"${existing.name}" is already in your list (${existing.quantity}x). Remove it or update its quantity.`
      );
      return;
    }

    onChange([...devices, parsed.item]);
    setDraft('');
  };

  const handleUpdateDuplicateQuantity = () => {
    if (!duplicateCandidate) return;
    const updated = devices.map((item, idx) =>
      idx === duplicateCandidate.index
        ? { ...item, quantity: duplicateCandidate.nextQuantity }
        : item
    );
    onChange(updated);
    setDraft('');
    setInputError(null);
    setDuplicateCandidate(null);
  };

  const handleRemoveDevice = (indexToRemove) => {
    clearLocalFeedback();
    onChange(devices.filter((_, idx) => idx !== indexToRemove));
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddDevice();
    }
  };

  const activeError = inputError || error;
  const totalUnits = devices.reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  return (
    <div className="w-full">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3]"
        >
          {label}
          {required && (
            <span className="text-[#087F8C] dark:text-[#54D6BE] ml-0.5">*</span>
          )}
        </label>
        {devices.length > 0 && (
          <span className="text-xs font-mono tabular-nums text-[#25343A]/70 dark:text-[#A9BEC0]">
            {devices.length} {devices.length === 1 ? 'device' : 'devices'} · {totalUnits}x total
          </span>
        )}
      </div>

      {/* Input + Add Button Row */}
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          id={id}
          name={id}
          type="text"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            clearLocalFeedback();
          }}
          onKeyDown={handleKeyDown}
          placeholder="Enter device name and quantity (e.g. Adapter 1x)"
          aria-invalid={Boolean(activeError)}
          aria-describedby={activeError ? `${id}-error` : `${id}-hint`}
          className={`flex-1 px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border transition-colors duration-150 placeholder:text-[#25343A]/45 dark:placeholder:text-[#A9BEC0]/55 focus:outline-none focus:ring-2 ${
            activeError
              ? 'border-red-600 dark:border-red-400 focus:ring-red-600/20 dark:focus:ring-red-400/25 focus:border-red-600 dark:focus:border-red-400'
              : 'border-[#E2EAE9] dark:border-[#30464C] focus:border-[#087F8C] dark:focus:border-[#54D6BE] focus:ring-[#087F8C]/20 dark:focus:ring-[#54D6BE]/25'
          }`}
        />
        <button
          type="button"
          onClick={handleAddDevice}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg border border-[#087F8C] dark:border-[#54D6BE] bg-[#087F8C] dark:bg-[#1B3037] text-white dark:text-[#54D6BE] hover:bg-[#123F46] dark:hover:bg-[#234048] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F8C] dark:focus-visible:ring-[#54D6BE] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add</span>
        </button>
      </div>

      {/* Inline Validation Error + Optional Duplicate Quantity Update */}
      {activeError && (
        <div
          id={`${id}-error`}
          role="alert"
          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-700 dark:text-red-400 font-medium"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{activeError}</span>
          </span>
          {duplicateCandidate &&
            duplicateCandidate.nextQuantity !== duplicateCandidate.existingQuantity && (
              <button
                type="button"
                onClick={handleUpdateDuplicateQuantity}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-[#087F8C]/40 dark:border-[#54D6BE]/40 bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#54D6BE] hover:bg-[#E2F2F0] dark:hover:bg-[#1E353D] transition-colors cursor-pointer whitespace-nowrap"
              >
                Update to {duplicateCandidate.nextQuantity}x
              </button>
            )}
        </div>
      )}

      {/* Hint Text */}
      <p
        id={`${id}-hint`}
        className="mt-1.5 text-xs text-[#25343A]/65 dark:text-[#A9BEC0]"
      >
        Add each electronic device separately with its quantity.
      </p>

      {/* Legacy Conversion Notice (only shown when editing older plain-text requests) */}
      {legacyOriginalSummary && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-[#087F8C] dark:text-[#54D6BE] bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg px-3 py-2">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Previously saved as plain text:{' '}
            <strong className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
              {legacyOriginalSummary}
            </strong>
          </span>
        </p>
      )}

      {/* Removable Device Chips */}
      {devices.length > 0 && (
        <div
          aria-label="Added electronic devices"
          className="mt-3 flex flex-wrap gap-2 p-3 rounded-lg bg-[#F1F8F7]/70 dark:bg-[#101B20]/70 border border-[#E2EAE9] dark:border-[#30464C]"
        >
          {devices.map((device, index) => (
            <span
              key={`${device.name.toLowerCase()}-${index}`}
              className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 text-xs font-medium rounded-lg bg-white dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] border border-[#087F8C]/30 dark:border-[#54D6BE]/35 shadow-2xs"
            >
              <span className="truncate max-w-[180px]" title={device.name}>
                {device.name}
              </span>
              <span aria-hidden="true" className="text-[#25343A]/40 dark:text-[#A9BEC0]/50">
                ·
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                {device.quantity}x
              </span>
              <button
                type="button"
                onClick={() => handleRemoveDevice(index)}
                aria-label={`Remove ${device.name}`}
                title={`Remove ${device.name}`}
                className="ml-0.5 p-1 rounded-md text-[#25343A]/55 dark:text-[#A9BEC0] hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F8C] dark:focus-visible:ring-[#54D6BE] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
