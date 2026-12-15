export const brand = {
  en: { name: 'Dabino', subtitle: 'Billing Desk' },
  fa: { name: 'دابینو', subtitle: 'میز صورتحساب' },
} as const;

export function deskTitle(locale: keyof typeof brand) {
  const { name, subtitle } = brand[locale];
  return `${name} | ${subtitle}`;
}
