export const SUPPORT_WHATSAPP_NUMBER = '919892497879';
export const SUPPORT_WHATSAPP_DISPLAY = '+91 98924 97879';

export interface MaterialRequestInput {
  materialName: string;
  subject: string;
  examLevel: string;
  details?: string;
  studentName?: string;
  studentEmail?: string;
}

export function buildWhatsAppMaterialMessage(input: MaterialRequestInput): string {
  const lines = [
    'Hello ConceptCleared Study Desk,',
    '',
    '*Study Material / PDF Request*',
    `• Requested PDF / Topic: ${input.materialName.trim()}`,
    `• Subject: ${input.subject}`,
    `• Class / Target: ${input.examLevel}`,
  ];

  if (input.details?.trim()) {
    lines.push(`• Details: ${input.details.trim()}`);
  }
  if (input.studentName || input.studentEmail) {
    const identity = [input.studentName, input.studentEmail ? `(${input.studentEmail})` : '']
      .filter(Boolean)
      .join(' ');
    lines.push(`• Student: ${identity}`);
  }

  lines.push('', 'Please upload or share access on ConceptCleared LMS. Thank you!');
  return lines.join('\n');
}

export function buildWhatsAppMaterialUrl(input: MaterialRequestInput): string {
  const message = buildWhatsAppMaterialMessage(input);
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}
