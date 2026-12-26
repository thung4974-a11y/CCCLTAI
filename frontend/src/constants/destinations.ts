export interface DestinationPreset {
 id: string;
 name: string;
 category: string;
 image: string;
}

export const DESTINATION_PRESETS: DestinationPreset[] = [
 {
 id: 'sapa',
 name: 'Sapa Ruộng bậc thang & Mù sương',
 category: 'Trekking',
 image: 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=800&q=80',
 },
 {
 id: 'hagiang',
 name: 'Hà Giang Mã Pí Lèng & Hẻm Tu Sản',
 category: 'Phượt',
 image: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=800&q=80',
 },
 {
 id: 'mocchau',
 name: 'Mộc Châu Mùa hoa & Đồi chè',
 category: 'Khám phá',
 image: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=800&q=80',
 },
 {
 id: 'ninhbinh',
 name: 'Ninh Bình Tràng An & Tam Cốc',
 category: 'Nghỉ dưỡng',
 image: 'https://images.unsplash.com/photo-1576487248805-cf45f6bcc67f?auto=format&fit=crop&w=800&q=80',
 },
 {
 id: 'taxua',
 name: 'Tà Xùa Biển mây bồng bềnh',
 category: 'Săn mây',
 image: 'https://images.unsplash.com/photo-1486870591958-9b9d0d1dda99?auto=format&fit=crop&w=800&q=80',
 },
 {
 id: 'camping',
 name: 'Hòa Bình Cắm trại Rừng thông & Hồ',
 category: 'Team building',
 image: 'https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?auto=format&fit=crop&w=800&q=80',
 },
 {
 id: 'dalat',
 name: 'Đà Lạt Rừng thông sương sớm',
 category: 'Nghỉ dưỡng',
 image: 'https://images.unsplash.com/photo-1511497584788-87676104235f?auto=format&fit=crop&w=800&q=80',
 },
 {
 id: 'island',
 name: 'Hạ Long / Phú Quốc Vịnh biển ngọc',
 category: 'Biển đảo',
 image: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80',
 },
];
