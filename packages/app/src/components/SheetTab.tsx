import { Fragment, useState } from "react";
import { Sections } from "./Sections";
import { formatBonus, signed, type DerivedSheet, type RollBreakdown } from "@dnd/engine";
import { shortSave } from "./DcBig";
import { ABILITIES, ABILITY_NAMES, SKILLS, SKILL_NAMES, type Ability, type Character, type Skill } from "@dnd/schema";
import { KIND_NAMES, skillExtra } from "./Extras";
import type { ReactNode } from "react";
import { BreakdownLines } from "./Sheet";

type Open = (title: string, body: ReactNode) => void;
type OpenRoll = (title: string, base: RollBreakdown) => void;

const profMark = (p: 0 | 1 | 2 | boolean) => (p === 2 ? "◆" : p ? "●" : "○");
const profName = (p: 0 | 1 | 2 | boolean) => (p === 2 ? "expertise" : p ? "proficient" : "not proficient");

function RollRow({ title, sub, roll, mark, onOpen, extraTag }: { title: string; sub?: string; roll: RollBreakdown; mark: 0 | 1 | 2 | boolean; onOpen: () => void; extraTag?: string }) {
  return (
    <button className="row" onClick={onOpen} aria-label={`${title}, ${profName(mark)}, ${formatBonus(roll)}`}>
      <span className="prof" aria-hidden="true">
        {profMark(mark)}
      </span>
      <div className="row-main">
        <div className="row-title">{title}</div>
        {sub && <div className="row-sub">{sub}</div>}
      </div>
      {extraTag && <span className="tag extra-tag">{extraTag}</span>}
      {roll.autoFail && roll.autoFail.length > 0 && <span className="tag fail">fails</span>}
      {roll.advantage.length > 0 && roll.disadvantage.length === 0 ? <span className="tag adv">adv</span> : null}
      {roll.disadvantage.length > 0 && roll.advantage.length === 0 ? <span className="tag dis">disadv</span> : null}
      {roll.suggestions.length > 0 && <span className="tag">?</span>}
      <span className="num">{formatBonus(roll)}</span>
    </button>
  );
}

const KIND_LABEL = { race: "Race", background: "Background", feature: "Feature", feat: "Feat" } as const;

export function SheetTab({
  sheet,
  character,
  openAbility,
  open,
  openRoll,
  openTrait,
  openSkill,
  openTool,
  openAddExtra,
  openExtra,
  openAdjust,
  openPb,
  openCrit,
  openDefenses,
  onOptional,
  onOptionalAll,
  onOptionalBoth,
  openProficiencies,
  gifts = [],
  onGift,
}: {
  /** Campaign gifts the table has (Charm of Sunlight): tick to give one to this character. */
  gifts?: { id: string; name: string; summary: string; have: boolean; background?: boolean }[];
  onGift?: (id: string, on: boolean) => void;
  sheet: DerivedSheet;
  character: Character;
  /** An ability's breakdown, and changing it by hand. */
  openAbility: (ab: Ability) => void;
  open: Open;
  openRoll: OpenRoll;
  openTrait: (id: string) => void;
  openSkill: (s: Skill) => void;
  /** A tool or instrument check (undefined: one you aren't proficient with); the ability is picked each time. */
  openTool: (name?: string) => void;
  openAddExtra: () => void;
  openExtra: (id: string) => void;
  /** Bonuses and penalties by hand on saves, skills or passive senses. */
  openAdjust: (kind: "save" | "skill" | "passive") => void;
  /** The proficiency bonus, and changing it by hand. */
  openPb: () => void;
  /** The critical hit range, and setting it by hand. */
  openCrit: () => void;
  /** Resistances, immunities and vulnerabilities by hand. */
  openDefenses: () => void;
  /** Turn a Tasha's optional class feature on or off. */
  onOptional: (id: string, on: boolean) => void;
  onOptionalAll: (ids: string[], on: boolean) => void;
  /** Keep what an optional feature replaces too (beyond the rules). */
  onOptionalBoth: (id: string, both: boolean) => void;
  /** Take away (or give back) a proficiency by the table's ruling. */
  openProficiencies: () => void;
}) {
  const featTag = (id: string) => sheet.extras.find((x) => x.kind === "feat" && x.value === id)?.tag;
  return (
    <main>
      <section>
        <h2>Abilities</h2>
        <div className="abilities">
          {ABILITIES.map((ab) => (
            <button
              key={ab}
              className={`ability${character.abilityAdjust[ab]?.penalty ? " drained" : character.abilityAdjust[ab] ? " adjusted" : ""}${sheet.abilities[ab].asiOver ? " over-max" : ""}`}
              onClick={() => openAbility(ab)}
            >
              <small>{ABILITY_NAMES[ab]}</small>
              <b>{signed(sheet.abilities[ab].modifier)}</b>
              <span>{sheet.abilities[ab].score.total}</span>
              {sheet.abilities[ab].asiOver && <em className="over-tag">over 20</em>}
            </button>
          ))}
        </div>
              <button className={`row pb-row${character.pbAdjust?.bonus || character.pbAdjust?.penalty ? " adjusted" : ""}`} onClick={openPb}>
          <div className="row-main row-title">Proficiency bonus</div>
          <span className="num">{signed(sheet.proficiencyBonus)}</span>
        </button>
        <button className={`row crit-row${character.critAdjust ? " adjusted" : ""}`} onClick={openCrit}>
          <div className="row-main row-title">Critical hit</div>
          <span className="num">{sheet.critRange.at < 20 ? `${sheet.critRange.at}–20` : "20"}</span>
        </button>
      </section>

      <section>
        <h2>
          Saving throws
          <button className="link section-tool" onClick={() => openAdjust("save")}>
            ± Bonus or penalty
          </button>
        </h2>
        <div className="group">
          {ABILITIES.map((ab) => (
            <RollRow
              key={ab}
              title={ABILITY_NAMES[ab]}
              roll={sheet.saves[ab]}
              mark={sheet.saves[ab].proficient}
              onOpen={() => openRoll(`${ABILITY_NAMES[ab]} saving throw`, sheet.saves[ab])}
            />
          ))}
        </div>
      </section>

      <section>
        <h2>
          Skills
          <button className="link section-tool" onClick={() => openAdjust("skill")}>
            ± Bonus or penalty
          </button>
        </h2>
        <div className="group">
          {SKILLS.map((s) => (
            <RollRow
              key={s}
              title={SKILL_NAMES[s]}
              sub={ABILITY_NAMES[sheet.skills[s].ability]}
              roll={sheet.skills[s]}
              mark={sheet.skills[s].proficiency}
              {...(skillExtra(sheet, s) ? { extraTag: skillExtra(sheet, s)!.tag } : {})}
              onOpen={() => openSkill(s)}
            />
          ))}
        </div>
        <p className="note">○ not proficient, ● proficient, ◆ expertise</p>
      </section>

      <section>
        <h2>Tools and instruments</h2>
        <div className="group">
          {sheet.tools.map((t) => (
            <button className="row" key={t.name} onClick={() => openTool(t.name)}>
              <span className="prof" aria-hidden="true">
                {t.proficiency === 2 ? "◆" : "●"}
              </span>
              <div className="row-main">
                <div className="row-title">{t.name}</div>
                <div className="row-sub">{t.proficiency === 2 ? `Proficiency bonus doubled (${t.doubledBy})` : "Proficient"} · pick the ability when you roll</div>
              </div>
            </button>
          ))}
          <button className="row" onClick={() => openTool()}>
            <span className="prof" aria-hidden="true">○</span>
            <div className="row-main">
              <div className="row-title">Another tool or instrument</div>
              <div className="row-sub">Without proficiency</div>
            </div>
          </button>
        </div>
      </section>

      <section>
        <h2>
          Passive senses
          <button className="link section-tool" onClick={() => openAdjust("passive")}>
            ± Bonus or penalty
          </button>
        </h2>
        <div className="group">
          {(
            [
              ["Perception", sheet.passives.perception],
              ["Investigation", sheet.passives.investigation],
              ["Insight", sheet.passives.insight],
            ] as const
          ).map(([name, b]) => (
            <button className="row" key={name} onClick={() => open(`Passive ${name}`, <BreakdownLines b={b} totalLabel="Passive" />)}>
              <div className="row-main row-title">Passive {name}</div>
              <span className="num">{b.total}</span>
            </button>
          ))}
          {Object.entries(sheet.senses).map(([sense, range]) => {
            const from = sheet.senseSources[sense] ?? [];
            return (
              <div className="row" key={sense}>
                <div className="row-main">
                  <div className="row-title" style={{ textTransform: "capitalize" }}>
                    {sense}
                  </div>
                  {from.length > 0 && (
                    <div className="row-sub">
                      {from[0]!.label}
                      {from.length > 1 ? ` (best of: ${from.map((x) => `${x.label} ${x.value} ft`).join(", ")})` : ""}
                    </div>
                  )}
                </div>
                <span className="num">{range} ft</span>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h2>Features and traits</h2>
        <FeatureSections sheet={sheet} openTrait={openTrait} featTag={featTag} />
      </section>

      {sheet.optionalFeatures.length > 0 && (
        <section>
          <h2>Tasha's optional class features</h2>
          {sheet.optionalClasses.length > 0 && (
            <div className="group">
              {sheet.optionalClasses.map((oc) => (
                <label className="row check" key={oc.className}>
                  <input
                    type="checkbox"
                    checked={oc.on}
                    ref={(el) => {
                      if (el) el.indeterminate = oc.some;
                    }}
                    onChange={() => onOptionalAll(oc.ids, !oc.on)}
                  />
                  <div className="row-main">
                    <div className="row-title">Use Tasha's optional features: {oc.className}</div>
                    <div className="row-sub">{oc.on ? "All on. Untick to play the Player's Handbook version." : oc.some ? "Some on. Tick to switch them all on." : "All off: the Player's Handbook version."}</div>
                  </div>
                </label>
              ))}
            </div>
          )}
          <div className="group">
            {sheet.optionalFeatures.map((f) => (
              <Fragment key={f.id}>
                <label className="row check">
                  <input type="checkbox" checked={f.on} onChange={() => onOptional(f.id, !f.on)} />
                  <div className="row-main">
                    <div className="row-title">{f.name}</div>
                    <div className="row-sub">
                      {f.className} {f.level}
                      {f.instead ? ` · instead of ${f.instead.join(", ")}` : ""}
                      {f.summary ? ` · ${f.summary}` : ""}
                    </div>
                  </div>
                </label>
                {f.on && f.instead && (
                  <label className="row check sub-check">
                    <input type="checkbox" checked={f.both} onChange={() => onOptionalBoth(f.id, !f.both)} />
                    <div className="row-main">
                      <div className="row-title">Keep {f.instead.join(" and ")} too</div>
                      <div className="row-sub">{f.both ? `Beyond the rules: ${f.name} replaces ${f.instead.join(" and ")}. Both are on.` : `Normally you have one or the other.`}</div>
                    </div>
                  </label>
                )}
                {f.on && f.both && (
                  <p className="warn" role="alert">
                    {f.name} normally replaces {f.instead?.join(" and ")}: you have both. Keep it only if your DM agrees.
                  </p>
                )}
              </Fragment>
            ))}
          </div>
          <p className="note">On unless your table doesn't use them. Turning one off takes it (and what it gives) off the sheet, and brings back the feature it stood in for; its picks are kept.</p>
        </section>
      )}

      <section>
        <h2>Beyond the rules</h2>
        {sheet.extras.length > 0 && (
          <div className="group">
            {sheet.extras.map((x) => (
              <button className="row" key={x.id} onClick={() => openExtra(x.id)}>
                <div className="row-main">
                  <div className="row-title">{x.name}</div>
                  <div className="row-sub">
                    {KIND_NAMES[x.kind].one}
                    {x.reason ? ` · ${x.reason}` : ""}
                  </div>
                </div>
                <span className="tag extra-tag">{x.tag}</span>
              </button>
            ))}
          </div>
        )}
        <button className="big wide" style={{ marginTop: 10 }} onClick={openAddExtra}>
          Add a feat, skill, expertise, language, tool or spell
        </button>
        <p className="note">For what your DM or table gives you beyond the rules. The app asks how you got it and keeps the reason with it.</p>
      </section>

      {gifts.some((g) => g.background) && (
        <section>
          <h2>Background extras</h2>
          <div className="group">
            {gifts.filter((g) => g.background).map((g) => (
              <label key={g.id} className="row check">
                {onGift && <input type="checkbox" checked={g.have} onChange={() => onGift(g.id, !g.have)} />}
                <div className="row-main">
                  <div className="row-title">{g.name}</div>
                  <div className="row-sub">{g.summary}</div>
                </div>
              </label>
            ))}
          </div>
          <p className="note">{onGift ? "Extra features and specialties your table adds to a background. Ticked: this character has it, shown with its background's features." : "Given to you by your DM, shown with your background's features."}</p>
        </section>
      )}

      {gifts.some((g) => !g.background) && (
        <section>
          <h2>Campaign gifts</h2>
          <div className="group">
            {gifts.filter((g) => !g.background).map((g) => (
              <label key={g.id} className="row check">
                {onGift && <input type="checkbox" checked={g.have} onChange={() => onGift(g.id, !g.have)} />}
                <div className="row-main">
                  <div className="row-title">{g.name}</div>
                  <div className="row-sub">{g.summary}</div>
                </div>
              </label>
            ))}
          </div>
          <p className="note">{onGift ? "Your campaign's own boons and items of power. Ticked: this character has it, with its uses on Play and Actions." : "Given to you by your DM, with its uses on Play and Actions."}</p>
        </section>
      )}

      <section>
        <h2>
          Proficiencies
          <button className="link section-tool" onClick={openProficiencies}>
            Take away
          </button>
        </h2>
        <div className="group">
          {(
            [
              ["Armor", sheet.proficiencies.armor],
              ["Weapons", sheet.proficiencies.weapons],
              ["Tools", sheet.proficiencies.tools],
              ["Languages", sheet.proficiencies.languages],
            ] as const
          )
            .filter(([, list]) => list.length > 0)
            .map(([name, list]) => (
              <div className="row" key={name}>
                <div className="row-main">
                  <div className="row-title">{name}</div>
                  <div className="row-sub">{list.join(", ")}</div>
                </div>
              </div>
            ))}
        </div>
      {sheet.proficiencies.removed.length > 0 && (
          <p className="note">
            Taken away by your table: {sheet.proficiencies.removed.map((r) => r.target).join(", ")}.
          </p>
        )}
      </section>

      <section>
        <h2>
          Defenses
          <button className="link section-tool" onClick={openDefenses}>
            Change
          </button>
        </h2>
        <div className="group">
          {(
            [
              ["Resistances", sheet.defenses.resist],
              ["Immunities", sheet.defenses.immune],
              ["Vulnerabilities", sheet.defenses.vulnerable],
            ] as const
          ).map(([name, list]) => (
            <button className="row" key={name} onClick={openDefenses}>
              <div className="row-main">
                <div className="row-title">{name}</div>
                <div className="row-sub">{list.length ? list.map((v) => (v === "spells" ? "damage from spells" : v)).join(", ") : "none"}</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {sheet.warnings.length > 0 && (
        <section>
          <h2>Needs attention</h2>
          <div className="group">
            {sheet.warnings.map((w) => (
              <div className="row" key={w}>
                <div className="row-main row-sub">{w}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

/**
 * Features and traits in sections: race, each class and then its subclass, background, feats, beyond the rules; by the level they come at, a pick under the feature it was picked in. A search across all of them.
 */
function FeatureSections({ sheet, openTrait, featTag }: { sheet: DerivedSheet; openTrait: (id: string) => void; featTag: (id: string) => string | undefined }) {
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const list = sheet.features.filter((f) => !f.common && (!query || [f.name, f.summary ?? "", f.group?.subclass ?? "", f.group?.pickedIn ?? ""].join(" ").toLowerCase().includes(query)));
  const groups = new Map<string, { label: string; order: number; items: typeof list }>();
  for (const f of list) {
    const g = f.group ?? { key: "other", label: "Other", order: 90 };
    const at = groups.get(g.key) ?? groups.set(g.key, { label: g.label, order: g.order, items: [] }).get(g.key)!;
    at.items.push(f);
  }
  const sorted = [...groups.entries()].sort((a, b) => a[1].order - b[1].order);
  const sortKey = (f: (typeof list)[number]) => [String(f.group?.level ?? 0).padStart(2, "0"), (f.group?.pickedIn ?? f.name).toLowerCase(), f.group?.pickedIn ? "1" : "0", f.name.toLowerCase()].join("|");
  return (
    <>
      <input className="search" type="search" placeholder="Search features and traits" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search features and traits" />
      {query && !list.length && <p className="note">No feature or trait matches "{q}".</p>}
      <Sections
        storageKey="sheet-features"
        label="Features and traits"
        searching={!!query}
        sections={sorted.map(([key, g]) => ({
          key,
          label: g.label,
          count: g.items.length,
          body: (
            <div className="group">
              {[...g.items]
                .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
                .map((f) => (
                  <button className={f.group?.pickedIn ? "row picked" : "row"} key={f.id} onClick={() => openTrait(f.id)}>
                    <div className="row-main">
                      <div className="row-title">{f.name}</div>
                      <div className="row-sub">
                        {f.group?.level !== undefined && <span className="lvl">Level {f.group.level}</span>}
                        {f.group?.pickedIn && `${f.group.level !== undefined ? " · " : ""}picked in ${f.group.pickedIn}`}
                        {(f.group?.level !== undefined || f.group?.pickedIn) && (f.summary || !f.group) ? " · " : ""}
                        {f.summary ?? (!f.group ? KIND_LABEL[f.kind] : "")}
                      </div>
                    </div>
                    {f.dc && (
                      <span className="tag dc-tag">
                        DC {f.dc.value} {shortSave(f.dc.save)}
                      </span>
                    )}
                    {featTag(f.id) && <span className="tag extra-tag">{featTag(f.id)}</span>}
                    {f.text && <span className="tag">text</span>}
                  </button>
                ))}
            </div>
          ),
        }))}
      />
    </>
  );
}
