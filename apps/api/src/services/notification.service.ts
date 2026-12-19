import { supabaseAdmin } from '../config/supabase';

export async function createInAppNotification(params: {
  userId: string;
  category: 'PAYMENT' | 'PURCHASE' | 'COURSE' | 'NOTE' | 'ASSIGNMENT' | 'TEST_SERIES' | 'SECURITY' | 'ANNOUNCEMENT';
  title: string;
  message: string;
  actionUrl?: string;
}): Promise<void> {
  await supabaseAdmin.from('notifications').insert({
    user_id: params.userId,
    category: params.category,
    title: params.title,
    message: params.message,
    action_url: params.actionUrl ?? null,
  });
}
