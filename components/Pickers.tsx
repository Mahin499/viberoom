"use client";
import { useState } from "react";
import {
  Balloon,
  Car,
  Check,
  Disc3,
  Flower2,
  GraduationCap,
  Music2,
  PartyPopper,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  Languages,
  Minus,
  Plus,
  Headphones,
  ShieldCheck,
} from "lucide-react";
import { Dialog, SelectButton, Toggle } from "./Controls";
import { languages, occasions, type Settings } from "@/lib/model";
const icons = [
  Balloon,
  GraduationCap,
  PartyPopper,
  Car,
  Headphones,
  Flower2,
  SlidersHorizontal,
];
export function OccasionPicker({
  value,
  onSelect,
  onClose,
}: {
  value: string;
  onSelect: (v: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="Choose an occasion" onClose={onClose}>
      {Object.entries(occasions).map(([category, options], i) => {
        const Icon = icons[i];
        return (
          <div className="picker-group" key={category}>
            <h3>
              <Icon size={16} />
              {category}
            </h3>
            <div className="chips">
              {options.map((o) => (
                <button
                  type="button"
                  key={o}
                  className={"chip " + (o === value ? "chosen" : "")}
                  onClick={() => {
                    onSelect(o);
                    onClose();
                  }}
                >
                  {o}
                  {o === value && <Check size={13} />}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </Dialog>
  );
}
export function SetupFields({
  s,
  change,
}: {
  s: Settings;
  change: (patch: Partial<Settings>) => void;
}) {
  const [picker, setPicker] = useState("");
  return (
    <>
      <div className="fields">
        <label>
          Host name
          <div className="input-icon">
            <UserRound size={16} />
            <input
              required
              maxLength={60}
              placeholder="Your name"
              value={s.hostName}
              onChange={(e) => change({ hostName: e.target.value })}
            />
          </div>
        </label>
        <div>
          <label id="occasion-label">Occasion</label>
          <SelectButton
            label="Choose occasion"
            onClick={() => setPicker("occasion")}
          >
            <PartyPopper size={16} />
            <span>{s.occasion}</span>
          </SelectButton>
        </div>
        {s.occasion === "Custom Occasion" && (
          <label className="full">
            Describe the occasion
            <input
              required
              maxLength={200}
              value={s.customOccasion}
              onChange={(e) => change({ customOccasion: e.target.value })}
            />
          </label>
        )}
        <div>
          <label>Music languages</label>
          <SelectButton
            label="Select music languages"
            onClick={() => setPicker("languages")}
          >
            <Languages size={16} />
            <span>
              {s.languages[0] === "Mixed / All Languages"
                ? "All languages"
                : s.languages.join(", ")}
            </span>
          </SelectButton>
        </div>
        <div>
          <label>Skip votes required</label>
          <div className="stepper">
            <button
              type="button"
              disabled={s.skipThreshold <= 1}
              aria-label="Decrease skip votes"
              onClick={() => change({ skipThreshold: s.skipThreshold - 1 })}
            >
              <Minus size={14} />
            </button>
            <span aria-live="polite">{s.skipThreshold}</span>
            <button
              type="button"
              disabled={s.skipThreshold >= 100}
              aria-label="Increase skip votes"
              onClick={() => change({ skipThreshold: s.skipThreshold + 1 })}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>
      </div>
      <div className="switch-row">
        <span className="tile-icon rose">
          <ShieldCheck size={19} />
        </span>
        <div>
          <strong>AI song filter</strong>
          <small>Keep requests in tune with your occasion.</small>
        </div>
        <Toggle
          checked={s.aiFilter}
          onChange={(v) => change({ aiFilter: v })}
          label="AI song filter"
        />
      </div>
      {picker === "occasion" && (
        <OccasionPicker
          value={s.occasion}
          onSelect={(occasion) => change({ occasion })}
          onClose={() => setPicker("")}
        />
      )}
      {picker === "languages" && (
        <Dialog title="Music languages" onClose={() => setPicker("")}>
          <div className="chips">
            {languages.map((l, i) => (
              <button
                type="button"
                key={l}
                className={"chip " + (s.languages.includes(l) ? "chosen" : "")}
                onClick={() => {
                  const list =
                    i === 0
                      ? [l]
                      : s.languages.includes(l)
                        ? s.languages.filter((v) => v !== l)
                        : [...s.languages.filter((v) => v !== languages[0]), l];
                  change({ languages: list.length ? list : [languages[0]] });
                }}
              >
                {l}
                {s.languages.includes(l) && <Check size={14} />}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="primary block"
            onClick={() => setPicker("")}
          >
            Done
          </button>
        </Dialog>
      )}
    </>
  );
}
export function PresetIcon({ name }: { name: string }) {
  const Icon =
    { party: PartyPopper, car: Car, coffee: Disc3, music: Music2 }[name] ||
    Sparkles;
  return <Icon size={16} />;
}
