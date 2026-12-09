/** 0 = empty, 1 = weak, 2 = fair, 3 = good, 4 = strong. Only a guide for the sign-up meter; the server rules still apply. */
export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: '' };
  let pts = 0;
  if (pw.length >= 8) pts++;
  if (pw.length >= 12) pts++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) pts++;
  if (/\d/.test(pw)) pts++;
  if (/[^A-Za-z0-9]/.test(pw)) pts++;
  if (pw.length < 8) pts = Math.min(pts, 1);
  const score = (pts <= 1 ? 1 : pts === 2 ? 2 : pts === 3 ? 3 : 4) as 1 | 2 | 3 | 4;
  return { score, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][score] };
}
