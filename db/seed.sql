-- Set-up rows for new drafts: the INSERT statements of migrations 0002, 0003, 0005, 0006 and 0010, word for word.
INSERT INTO public.cafe_tables (code)
  SELECT 'A' || lpad(n::text, 2, '0') FROM generate_series(1, 10) AS n;

INSERT INTO public.cafe_settings DEFAULT VALUES;

INSERT INTO public.branches
  (code, name_en, name_zh, address_en, address_zh, lat, lng, opens_at, closes_at, prep_minutes, sort_order)
VALUES
  ('bangsar', 'Mochi''s Bangsar', '麻薯 · 孟沙店',
   'Lot 8, Jalan Telawi 3, Bangsar Baru, 59100 Kuala Lumpur', '吉隆坡孟沙 Jalan Telawi 3，8 号（邮编 59100）',
   3.1310, 101.6713, '08:00', '21:00', 15, 1),
  ('mont-kiara', 'Mochi''s Mont Kiara', '麻薯 · 满家乐店',
   'G-12, Kiara Walk, Jalan Kiara, Mont Kiara, 50480 Kuala Lumpur', '吉隆坡满家乐 Jalan Kiara，Kiara Walk G-12（邮编 50480）',
   3.1711, 101.6520, '09:00', '22:00', 15, 2),
  ('bukit-bintang', 'Mochi''s Bukit Bintang', '麻薯 · 武吉免登店',
   'Lot 23, Jalan Bukit Bintang, 55100 Kuala Lumpur', '吉隆坡武吉免登路 23 号（邮编 55100）',
   3.1466, 101.7110, '10:00', '22:00', 20, 3),
  ('ttdi', 'Mochi''s TTDI', '麻薯 · TTDI 店',
   '17, Jalan Tun Mohd Fuad 2, Taman Tun Dr Ismail, 60000 Kuala Lumpur', '吉隆坡敦依斯迈花园 Jalan Tun Mohd Fuad 2，17 号（邮编 60000）',
   3.1390, 101.6297, '08:00', '20:00', 10, 4),
  ('klcc', 'Mochi''s KLCC', '麻薯 · KLCC 店',
   'Kiosk C-05, Concourse Level, Jalan Ampang, 50088 Kuala Lumpur', '吉隆坡安邦路 Concourse 层 C-05 柜位（邮编 50088）',
   3.1579, 101.7120, '10:00', '22:00', 20, 5);

INSERT INTO public.branch_menu_overrides (branch_id, dish_id)
  SELECT b.id, x.dish_id FROM public.branches b
  JOIN (VALUES ('bangsar', 'onigiri'), ('ttdi', 'basque'), ('ttdi', 'macchiato'), ('klcc', 'curry'))
    AS x(code, dish_id) ON x.code = b.code;

INSERT INTO public.delivery_settings DEFAULT VALUES;

INSERT INTO public.delivery_fee_tiers (up_to_km, fee) VALUES (3, 3), (5, 5), (8, 8);

INSERT INTO public.membership_settings (id) VALUES (true);

INSERT INTO public.rewards_catalog
  (code, title_en, title_zh, kind, amount_off, max_discount, item_categories, modes, points_cost, monthly_limit, sort_order) VALUES
  ('rm3', 'RM 3 voucher', 'RM 3 代金券', 'fixed', 3, NULL, NULL, NULL, 100, 5, 10),
  ('topping', 'Free topping', '免费加料', 'free_topping', 0, 3, NULL, NULL, 120, 5, 20),
  ('rm5', 'RM 5 voucher', 'RM 5 代金券', 'fixed', 5, NULL, NULL, NULL, 160, 5, 30),
  ('delivery', 'Free delivery voucher', '免配送费券', 'free_delivery', 0, NULL, NULL, ARRAY['delivery'], 180, 4, 40),
  ('drink', 'Free drink', '免费饮品', 'free_item', 0, NULL, ARRAY['coffee', 'tea'], NULL, 380, 2, 50),
  ('cake', 'Free cake', '免费蛋糕', 'free_item', 0, NULL, ARRAY['cake'], NULL, 480, 2, 60),
  ('bday_rm5', 'Birthday RM 5 voucher', '生日 RM 5 代金券', 'fixed', 5, NULL, NULL, NULL, NULL, NULL, 110),
  ('bday_drink', 'Birthday free drink', '生日免费饮品', 'free_item', 0, NULL, ARRAY['coffee', 'tea'], NULL, NULL, NULL, 120),
  ('bday_cake', 'Birthday free cake', '生日免费蛋糕', 'free_item', 0, NULL, ARRAY['cake'], NULL, NULL, NULL, 130),
  ('tier_delivery', 'Member free delivery', '会员免配送费券', 'free_delivery', 0, NULL, NULL, ARRAY['delivery'], NULL, NULL, 140);

INSERT INTO public.membership_tiers
  (code, rank, name_en, name_zh, upgrade_spend, renewal_spend, points_multiplier, birthday_reward, monthly_reward) VALUES
  ('little', 1, 'Little Bear', '小熊', 0, 0, 1.0, NULL, NULL),
  ('honey', 2, 'Honey Bear', '蜂蜜熊', 250, 150, 1.2, 'bday_rm5', NULL),
  ('blossom', 3, 'Blossom Bear', '花花熊', 700, 500, 1.5, 'bday_drink', 'tier_delivery'),
  ('royal', 4, 'Royal Bear', '皇家熊', 1500, 1000, 2.0, 'bday_cake', NULL);

INSERT INTO public.announcements(slug,title_en,title_zh,summary_en,summary_zh,body_en,body_zh,cta_path,audience) VALUES
 ('seasonal-sips','A little seasonal inspiration','季节饮品小灵感','Explore our drinks — a demo announcement.','探索我们的饮品——示范公告。','Demo preview only. No special price or redeemable offer is included. Menu availability and normal prices apply.','仅为示范预览，不提供特别价格或可兑换优惠。以菜单供应及正常价格为准。','/menu','all'),
 ('bakery-preview','Fresh bakes, happy bears','新鲜烘焙，开心小熊','A bakery preview for your next visit.','为下次到访准备的烘焙预览。','Sample announcement, not a promotion you can redeem. Browse the current menu for available bakes.','示范公告，并非可兑换优惠。请查看当前菜单的烘焙商品。','/menu','all'),
 ('member-perks','Discover your bear benefits','探索小熊会员福利','Learn about the existing membership programme.','了解现有会员计划。','Demo announcement. Existing tier, points and coupon rules remain unchanged. No extra rewards are granted by this announcement.','示范公告。现有等级、积分和优惠券规则不变。本公告不会发放额外奖励。','/membership','members'),
 ('festive-preview','A cosy festive preview','温馨节庆预览','A sample announcement from Mochi.','来自 Mochi 的示范公告。','For demonstration only. No festive discount, double points or free delivery campaign is active through this announcement.','仅供示范。本公告不启动节庆折扣、双倍积分或免配送费活动。','/menu','all');

