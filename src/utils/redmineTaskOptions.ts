import type { CheerioAPI } from 'cheerio';

export function extractTaskCustomFields($: CheerioAPI) {
  const fields: Record<string, {
    id: string;
    options: Array<{ id: string; name: string }>;
  }> = {};

  $('select[id^="issue_custom_field_values_"], input[type="text"][id^="issue_custom_field_values_"], textarea[id^="issue_custom_field_values_"]').each((_index, el) => {
    const fieldId = $(el).attr('id')!;
    const label = $(`label[for="${fieldId}"]`).text().replace(/\*/g, '').trim();
    if (!label) return;

    const options: Array<{ id: string; name: string }> = [];
    $(el).find('option').each((_optionIndex, option) => {
      const id = $(option).attr('value');
      if (id) options.push({ id, name: $(option).text().trim() });
    });
    fields[label] = {
      id: fieldId.replace('issue_custom_field_values_', ''),
      options,
    };
  });

  return fields;
}
