const MARKS = {
  veg: { label: "Vegetarian", color: "#138a3d" },
  egg: { label: "Contains egg", color: "#b7791f" },
  nonveg: { label: "Non-vegetarian", color: "#8c2f1b" },
};

/** The veg, egg and non-veg marks printed on every food packet in India. */
export function FoodMark({ type }: { type: keyof typeof MARKS }) {
  const { label, color } = MARKS[type];
  return (
    <svg role="img" aria-label={label} viewBox="0 0 16 16" className="size-4 shrink-0 rounded-[3px] bg-white">
      <rect x="1" y="1" width="14" height="14" rx="1.5" fill="none" stroke={color} strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4.2 12 11.4H4z" fill={color} /> : <circle cx="8" cy="8" r="3.4" fill={color} />}
    </svg>
  );
}

export const DIETS = {
  veg: { label: "Vegetarian", about: "No meat, fish or eggs", mark: "veg" },
  jain: { label: "Jain", about: "Only Jain-friendly dishes", mark: "veg" },
  eggetarian: { label: "Eggetarian", about: "Vegetarian, plus eggs", mark: "egg" },
  nonveg: { label: "Non-vegetarian", about: "Everything", mark: "nonveg" },
} as const;
export const allergenLabel = (allergen: string) => allergen.replaceAll("_", " ");
