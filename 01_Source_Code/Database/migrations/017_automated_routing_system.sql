-- Migration 017: Automated Complaint Routing & Officer Assignment System
-- Strictly additive & idempotent. Preserves all existing complaints, users, officers, and passcodes.
-- Authoritative source: uploaded department_directory.csv (28 depts) & grievance_category_master.csv (50 categories).

-- 1. Authoritative Government Departments Table (28 Departments: D001-D028)
CREATE TABLE IF NOT EXISTS public.departments (
  department_id TEXT PRIMARY KEY,
  department_name TEXT NOT NULL UNIQUE,
  service_scope TEXT,
  jurisdiction_type TEXT DEFAULT 'District-wide',
  jurisdiction_mapping TEXT,
  contact_email_demo TEXT,
  contact_channel TEXT,
  mock_webhook_id TEXT,
  is_real_contact BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

-- 2. Authoritative Complaint Categories & Department Mapping Table (50 Categories: C001-C050)
CREATE TABLE IF NOT EXISTS public.complaint_categories (
  category_id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  responsible_department_id TEXT NOT NULL REFERENCES public.departments(department_id) ON UPDATE CASCADE,
  responsible_department TEXT NOT NULL,
  default_assignee TEXT,
  sla_days INTEGER NOT NULL DEFAULT 3 CHECK (sla_days > 0),
  sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  identity_hiding BOOLEAN NOT NULL DEFAULT FALSE,
  default_priority TEXT NOT NULL DEFAULT 'MEDIUM',
  auto_resolution_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  policy_note TEXT,
  required_fields TEXT DEFAULT '',
  evidence_mode TEXT DEFAULT 'officer_note',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_complaint_categories_dept ON public.complaint_categories(responsible_department_id);
CREATE INDEX IF NOT EXISTS idx_complaint_categories_active ON public.complaint_categories(active);
ALTER TABLE public.complaint_categories ENABLE ROW LEVEL SECURITY;

-- 3. Seed All 28 Departments (idempotent; preserves admin edits on conflict)
INSERT INTO public.departments (department_id, department_name, service_scope, jurisdiction_type, jurisdiction_mapping, contact_email_demo, contact_channel, mock_webhook_id, is_real_contact, notes) VALUES
  ('D001', 'Public Works Department', 'Road maintenance, potholes, street infrastructure', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-pwd@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D001', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D002', 'Water Supply Department', 'Water supply, pipeline leakage, water quality', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-water@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D002', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D003', 'Sanitation Department', 'Waste collection, public cleanliness, drainage cleaning', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-sanitation@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D003', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D004', 'Public Health Department', 'Public health facilities, sanitation-related health risks', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-health@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D004', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D005', 'Electricity Distribution Department', 'Streetlights, power supply and electrical hazards', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-electricity@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D005', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D006', 'Revenue Department', 'Land records, certificates and revenue administration', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-revenue@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D006', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D007', 'Rural Development Department', 'Gram panchayat services and rural infrastructure', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-rural@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D007', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D008', 'Municipal Administration', 'Urban civic services, public spaces and municipal assets', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-municipal@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D008', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D009', 'Women and Child Development Department', 'Women and child welfare service access', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-wcd@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D009', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D010', 'Social Justice Department', 'Social welfare scheme access and inclusion', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-socialjustice@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D010', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D011', 'Education Department', 'Government school facilities and education services', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-education@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D011', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D012', 'Transport Department', 'Public transport stops, bus services and road safety', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-transport@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D012', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D013', 'Agriculture Department', 'Agricultural extension services and input-related grievances', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-agriculture@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D013', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D014', 'Animal Husbandry Department', 'Veterinary services and stray/livestock issues', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-animal@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D014', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D015', 'Food and Civil Supplies Department', 'Public distribution system and ration services', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-pds@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D015', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D016', 'Police / Public Safety Liaison', 'Public safety concerns requiring authorised review', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-safety@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D016', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D017', 'District Women Support Cell', 'Confidential women-safety and harassment-related intake', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-womensupport@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D017', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D018', 'District Child Protection Unit', 'Child protection and child-safety referrals', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-childprotection@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D018', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D019', 'Disaster Management Cell', 'Flooding, storm damage and emergency coordination', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-disaster@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D019', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D020', 'District Grievance Coordination Cell', 'Cross-department routing, tracking and escalation', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'demo-grievance@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D020', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D021', 'Road Inspection Cell', 'Road Inspection', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D021@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D021', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D022', 'Water Operations Cell', 'Water Operations', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D022@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D022', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D023', 'Sewer Maintenance Cell', 'Sewer Maintenance', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D023@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D023', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D024', 'Urban Forestry Cell', 'Urban Forestry', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D024@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D024', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D025', 'Accessibility Cell', 'Accessibility', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D025@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D025', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D026', 'Health Inspection Cell', 'Health Inspection', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D026@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D026', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D027', 'Digital Services Cell', 'Digital Services', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D027@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D027', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.'),
  ('D028', 'Traffic Engineering Cell', 'Traffic Engineering', 'District-wide', 'All 16 sample talukas: Nanded; Ardhapur; Mudkhed; Bhokar; Biloli; Degloor; Kandhar; Loha; Naigaon; Hadgaon; Kinwat; Mahur; Dharmabad; Umri; Himayatnagar; Mukhed', 'D028@example.invalid', 'Mock email + mock webhook', 'MOCK-WEBHOOK-D028', FALSE, 'Synthetic demo routing entry; not an official government contact or directory.')
ON CONFLICT (department_id) DO NOTHING;

-- 4. Seed All 50 Complaint Categories (idempotent; preserves admin mapping changes on conflict)
INSERT INTO public.complaint_categories (category_id, category, subcategory, responsible_department_id, responsible_department, default_assignee, sla_days, sensitive, identity_hiding, default_priority, auto_resolution_allowed, policy_note, required_fields, evidence_mode) VALUES
  ('C001', 'Roads and Infrastructure', 'Potholes / damaged roads', 'D021', 'Road Inspection Cell', 'Road Inspection Cell - Duty Officer (Demo)', 2, FALSE, FALSE, 'HIGH', TRUE, 'Eligible subject to original safeguards', 'landmark|access_blocked', 'before_after'),
  ('C002', 'Roads and Infrastructure', 'Footpath / sidewalk damage', 'D001', 'Public Works Department', 'Public Works Department - Duty Officer (Demo)', 7, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'affected_sites|access_blocked', 'before_after'),
  ('C003', 'Water Supply', 'Pipeline leakage', 'D022', 'Water Operations Cell', 'Water Operations Cell - Duty Officer (Demo)', 1, FALSE, FALSE, 'HIGH', TRUE, 'Eligible subject to original safeguards', 'recurring|landmark', 'before_after'),
  ('C004', 'Water Supply', 'Irregular water supply', 'D002', 'Water Supply Department', 'Water Supply Department - Duty Officer (Demo)', 5, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'impact|affected_sites', 'officer_note'),
  ('C005', 'Water Supply', 'Water quality concern', 'D002', 'Water Supply Department', 'Water Supply Department - Duty Officer (Demo)', 2, TRUE, TRUE, 'HIGH', FALSE, 'Human review required', 'time_band|recurring', 'officer_note'),
  ('C006', 'Sanitation and Waste', 'Missed waste collection', 'D003', 'Sanitation Department', 'Sanitation Department - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'access_blocked|impact', 'before_after'),
  ('C007', 'Sanitation and Waste', 'Open dumping / litter', 'D003', 'Sanitation Department', 'Sanitation Department - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'landmark|time_band', 'before_after'),
  ('C008', 'Drainage and Flooding', 'Blocked drainage', 'D023', 'Sewer Maintenance Cell', 'Sewer Maintenance Cell - Duty Officer (Demo)', 1, FALSE, FALSE, 'HIGH', TRUE, 'Eligible subject to original safeguards', 'affected_sites|access_blocked', 'before_after'),
  ('C009', 'Street Lighting and Electricity', 'Streetlight not working', 'D005', 'Electricity Distribution Department', 'Electricity Distribution Department - Duty Officer (Demo)', 5, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'recurring|landmark', 'before_after'),
  ('C010', 'Street Lighting and Electricity', 'Exposed wire / electrical hazard', 'D005', 'Electricity Distribution Department', 'Electricity Distribution Department - Duty Officer (Demo)', 1, TRUE, TRUE, 'CRITICAL', FALSE, 'Human review required', 'impact|affected_sites', 'officer_note'),
  ('C011', 'Public Health Services', 'Public health centre facility issue', 'D026', 'Health Inspection Cell', 'Health Inspection Cell - Duty Officer (Demo)', 3, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'time_band|recurring', 'officer_note'),
  ('C012', 'Public Health Services', 'Unsafe public sanitation condition', 'D004', 'Public Health Department', 'Public Health Department - Duty Officer (Demo)', 2, TRUE, TRUE, 'HIGH', FALSE, 'Human review required', 'access_blocked|impact', 'officer_note'),
  ('C013', 'Revenue and Land Records', 'Delayed certificate / record service', 'D006', 'Revenue Department', 'Revenue Department - Duty Officer (Demo)', 8, FALSE, FALSE, 'LOW', TRUE, 'Eligible subject to original safeguards', 'landmark|time_band', 'officer_note'),
  ('C014', 'Revenue and Land Records', 'Land record correction request', 'D006', 'Revenue Department', 'Revenue Department - Duty Officer (Demo)', 15, FALSE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'affected_sites|access_blocked', 'officer_note'),
  ('C015', 'Rural Civic Services', 'Gram panchayat service issue', 'D007', 'Rural Development Department', 'Rural Development Department - Duty Officer (Demo)', 7, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'recurring|landmark', 'officer_note'),
  ('C016', 'Municipal Civic Services', 'Public park / public space maintenance', 'D008', 'Municipal Administration', 'Municipal Administration - Duty Officer (Demo)', 7, FALSE, FALSE, 'LOW', TRUE, 'Eligible subject to original safeguards', 'impact|affected_sites', 'before_after'),
  ('C017', 'Women and Child Welfare', 'Women safety / harassment concern', 'D017', 'District Women Support Cell', 'District Women Support Cell - Duty Officer (Demo)', 1, TRUE, TRUE, 'CRITICAL', FALSE, 'Human review required', 'time_band|recurring', 'officer_note'),
  ('C018', 'Women and Child Welfare', 'Child safety / protection concern', 'D018', 'District Child Protection Unit', 'District Child Protection Unit - Duty Officer (Demo)', 1, TRUE, TRUE, 'CRITICAL', FALSE, 'Human review required', 'access_blocked|impact', 'officer_note'),
  ('C019', 'Social Welfare', 'Welfare scheme application delay', 'D010', 'Social Justice Department', 'Social Justice Department - Duty Officer (Demo)', 10, FALSE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'landmark|time_band', 'officer_note'),
  ('C020', 'Education', 'Government school infrastructure issue', 'D011', 'Education Department', 'Education Department - Duty Officer (Demo)', 5, TRUE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'affected_sites|access_blocked', 'officer_note'),
  ('C021', 'Transport', 'Bus stop / public transport facility issue', 'D028', 'Traffic Engineering Cell', 'Traffic Engineering Cell - Duty Officer (Demo)', 3, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'recurring|landmark', 'officer_note'),
  ('C022', 'Agriculture', 'Agricultural extension service request', 'D013', 'Agriculture Department', 'Agriculture Department - Duty Officer (Demo)', 7, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'impact|affected_sites', 'officer_note'),
  ('C023', 'Agriculture', 'Irrigation support / canal maintenance', 'D013', 'Agriculture Department', 'Agriculture Department - Duty Officer (Demo)', 3, FALSE, FALSE, 'HIGH', TRUE, 'Eligible subject to original safeguards', 'time_band|recurring', 'officer_note'),
  ('C024', 'Animal Husbandry', 'Veterinary service access issue', 'D014', 'Animal Husbandry Department', 'Animal Husbandry Department - Duty Officer (Demo)', 3, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'access_blocked|impact', 'officer_note'),
  ('C025', 'Food and Civil Supplies', 'Ration shop service grievance', 'D015', 'Food and Civil Supplies Department', 'Food and Civil Supplies Department - Duty Officer (Demo)', 7, FALSE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'landmark|time_band', 'officer_note'),
  ('C026', 'Public Safety', 'Threat / immediate public safety concern', 'D016', 'Police / Public Safety Liaison', 'Police / Public Safety Liaison - Duty Officer (Demo)', 1, TRUE, TRUE, 'CRITICAL', FALSE, 'Human review required', 'affected_sites|access_blocked', 'officer_note'),
  ('C027', 'Disaster Management', 'Localised flooding / storm damage', 'D019', 'Disaster Management Cell', 'Disaster Management Cell - Duty Officer (Demo)', 1, FALSE, FALSE, 'CRITICAL', FALSE, 'Human review required', 'recurring|landmark', 'officer_note'),
  ('C028', 'District Coordination', 'Complaint routed to wrong department', 'D020', 'District Grievance Coordination Cell', 'District Grievance Coordination Cell - Duty Officer (Demo)', 1, FALSE, FALSE, 'LOW', TRUE, 'Eligible subject to original safeguards', 'impact|affected_sites', 'officer_note'),
  ('C029', 'District Coordination', 'Repeated unresolved civic issue', 'D020', 'District Grievance Coordination Cell', 'District Grievance Coordination Cell - Duty Officer (Demo)', 5, FALSE, FALSE, 'HIGH', FALSE, 'Human review required', 'time_band|recurring', 'officer_note'),
  ('C030', 'Public Health Services', 'Confidential medical-service access concern', 'D004', 'Public Health Department', 'Public Health Department - Duty Officer (Demo)', 3, TRUE, TRUE, 'HIGH', FALSE, 'Human review required', 'access_blocked|impact', 'officer_note'),
  ('C031', 'Road Inspection', 'Broken bridge railing', 'D021', 'Road Inspection Cell', 'Road Inspection Cell - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', FALSE, 'Human review required', 'landmark|time_band', 'before_after'),
  ('C032', 'Water Operations', 'Tanker delivery missed', 'D022', 'Water Operations Cell', 'Water Operations Cell - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'affected_sites|access_blocked', 'officer_note'),
  ('C033', 'Sewer Maintenance', 'Overflowing sewer', 'D023', 'Sewer Maintenance Cell', 'Sewer Maintenance Cell - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'recurring|landmark', 'before_after'),
  ('C034', 'Urban Forestry', 'Fallen tree', 'D024', 'Urban Forestry Cell', 'Urban Forestry Cell - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', FALSE, 'Human review required', 'impact|affected_sites', 'before_after'),
  ('C035', 'Accessibility', 'Inaccessible public building', 'D025', 'Accessibility Cell', 'Accessibility Cell - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'time_band|recurring', 'officer_note'),
  ('C036', 'Health Inspection', 'Medical waste dumping', 'D026', 'Health Inspection Cell', 'Health Inspection Cell - Duty Officer (Demo)', 4, TRUE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'access_blocked|impact', 'officer_note'),
  ('C037', 'Digital Services', 'Portal data exposure', 'D027', 'Digital Services Cell', 'Digital Services Cell - Duty Officer (Demo)', 4, TRUE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'landmark|time_band', 'officer_note'),
  ('C038', 'Traffic Engineering', 'Faulty traffic signal', 'D028', 'Traffic Engineering Cell', 'Traffic Engineering Cell - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', FALSE, 'Human review required', 'affected_sites|access_blocked', 'officer_note'),
  ('C039', 'Agricultural extension services and input-related grievances', 'Crop survey delay', 'D013', 'Agriculture Department', 'Agriculture Department - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'recurring|landmark', 'officer_note'),
  ('C040', 'Government school facilities and education services', 'School meal supply', 'D011', 'Education Department', 'Education Department - Duty Officer (Demo)', 4, TRUE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'impact|affected_sites', 'officer_note'),
  ('C041', 'Road Inspection', 'Culvert collapse', 'D021', 'Road Inspection Cell', 'Road Inspection Cell - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', FALSE, 'Human review required', 'time_band|recurring', 'before_after'),
  ('C042', 'Water Operations', 'Broken public tap', 'D022', 'Water Operations Cell', 'Water Operations Cell - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'access_blocked|impact', 'officer_note'),
  ('C043', 'Sewer Maintenance', 'Missing manhole cover', 'D023', 'Sewer Maintenance Cell', 'Sewer Maintenance Cell - Duty Officer (Demo)', 2, TRUE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'landmark|time_band', 'before_after'),
  ('C044', 'Urban Forestry', 'Dangerous tree branch', 'D024', 'Urban Forestry Cell', 'Urban Forestry Cell - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', FALSE, 'Human review required', 'affected_sites|access_blocked', 'before_after'),
  ('C045', 'Accessibility', 'Lift failure', 'D025', 'Accessibility Cell', 'Accessibility Cell - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'recurring|landmark', 'officer_note'),
  ('C046', 'Health Inspection', 'Clinic cold storage', 'D026', 'Health Inspection Cell', 'Health Inspection Cell - Duty Officer (Demo)', 4, TRUE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'impact|affected_sites', 'officer_note'),
  ('C047', 'Digital Services', 'Account access issue', 'D027', 'Digital Services Cell', 'Digital Services Cell - Duty Officer (Demo)', 2, FALSE, TRUE, 'MEDIUM', FALSE, 'Human review required', 'time_band|recurring', 'officer_note'),
  ('C048', 'Traffic Engineering', 'Faded crossing', 'D028', 'Traffic Engineering Cell', 'Traffic Engineering Cell - Duty Officer (Demo)', 2, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'access_blocked|impact', 'officer_note'),
  ('C049', 'Public distribution system and ration services', 'Ration card correction', 'D015', 'Food and Civil Supplies Department', 'Food and Civil Supplies Department - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'landmark|time_band', 'officer_note'),
  ('C050', 'Public transport stops', 'Bus route suspension', 'D012', 'Transport Department', 'Transport Department - Duty Officer (Demo)', 4, FALSE, FALSE, 'MEDIUM', TRUE, 'Eligible subject to original safeguards', 'affected_sites|access_blocked', 'officer_note')
ON CONFLICT (category_id) DO NOTHING;

-- 5. Additive columns on public.officers (preserves existing passcode_hash, active, and logins)
ALTER TABLE public.officers
  ADD COLUMN IF NOT EXISTS department_id TEXT REFERENCES public.departments(department_id) ON UPDATE CASCADE,
  ADD COLUMN IF NOT EXISTS department_name TEXT,
  ADD COLUMN IF NOT EXISTS designation TEXT,
  ADD COLUMN IF NOT EXISTS ward_pattern TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX IF NOT EXISTS idx_officers_dept_active ON public.officers(department_id, active, available);

-- Ensure all 28 demo duty officers exist and have department_id + department_name + designation
INSERT INTO public.officers (staff_id, name, department_pattern, email, department_id, department_name, designation) VALUES
  ('AMC-FO-D001', 'Public Works Department - Duty Officer (Demo)', '^Public Works Department$', 'demo-pwd@example.invalid', 'D001', 'Public Works Department', 'Duty Officer'),
  ('AMC-FO-D002', 'Water Supply Department - Duty Officer (Demo)', '^Water Supply Department$', 'demo-water@example.invalid', 'D002', 'Water Supply Department', 'Duty Officer'),
  ('AMC-FO-D003', 'Sanitation Department - Duty Officer (Demo)', '^Sanitation Department$', 'demo-sanitation@example.invalid', 'D003', 'Sanitation Department', 'Duty Officer'),
  ('AMC-FO-D004', 'Public Health Department - Duty Officer (Demo)', '^Public Health Department$', 'demo-health@example.invalid', 'D004', 'Public Health Department', 'Duty Officer'),
  ('AMC-FO-D005', 'Electricity Distribution Department - Duty Officer (Demo)', '^Electricity Distribution Department$', 'demo-electricity@example.invalid', 'D005', 'Electricity Distribution Department', 'Duty Officer'),
  ('AMC-FO-D006', 'Revenue Department - Duty Officer (Demo)', '^Revenue Department$', 'demo-revenue@example.invalid', 'D006', 'Revenue Department', 'Duty Officer'),
  ('AMC-FO-D007', 'Rural Development Department - Duty Officer (Demo)', '^Rural Development Department$', 'demo-rural@example.invalid', 'D007', 'Rural Development Department', 'Duty Officer'),
  ('AMC-FO-D008', 'Municipal Administration - Duty Officer (Demo)', '^Municipal Administration$', 'demo-municipal@example.invalid', 'D008', 'Municipal Administration', 'Duty Officer'),
  ('AMC-FO-D009', 'Women and Child Development Department - Duty Officer (Demo)', '^Women and Child Development Department$', 'demo-wcd@example.invalid', 'D009', 'Women and Child Development Department', 'Duty Officer'),
  ('AMC-FO-D010', 'Social Justice Department - Duty Officer (Demo)', '^Social Justice Department$', 'demo-socialjustice@example.invalid', 'D010', 'Social Justice Department', 'Duty Officer'),
  ('AMC-FO-D011', 'Education Department - Duty Officer (Demo)', '^Education Department$', 'demo-education@example.invalid', 'D011', 'Education Department', 'Duty Officer'),
  ('AMC-FO-D012', 'Transport Department - Duty Officer (Demo)', '^Transport Department$', 'demo-transport@example.invalid', 'D012', 'Transport Department', 'Duty Officer'),
  ('AMC-FO-D013', 'Agriculture Department - Duty Officer (Demo)', '^Agriculture Department$', 'demo-agriculture@example.invalid', 'D013', 'Agriculture Department', 'Duty Officer'),
  ('AMC-FO-D014', 'Animal Husbandry Department - Duty Officer (Demo)', '^Animal Husbandry Department$', 'demo-animal@example.invalid', 'D014', 'Animal Husbandry Department', 'Duty Officer'),
  ('AMC-FO-D015', 'Food and Civil Supplies Department - Duty Officer (Demo)', '^Food and Civil Supplies Department$', 'demo-pds@example.invalid', 'D015', 'Food and Civil Supplies Department', 'Duty Officer'),
  ('AMC-FO-D016', 'Police / Public Safety Liaison - Duty Officer (Demo)', '^Police / Public Safety Liaison$', 'demo-safety@example.invalid', 'D016', 'Police / Public Safety Liaison', 'Duty Officer'),
  ('AMC-FO-D017', 'District Women Support Cell - Duty Officer (Demo)', '^District Women Support Cell$', 'demo-womensupport@example.invalid', 'D017', 'District Women Support Cell', 'Duty Officer'),
  ('AMC-FO-D018', 'District Child Protection Unit - Duty Officer (Demo)', '^District Child Protection Unit$', 'demo-childprotection@example.invalid', 'D018', 'District Child Protection Unit', 'Duty Officer'),
  ('AMC-FO-D019', 'Disaster Management Cell - Duty Officer (Demo)', '^Disaster Management Cell$', 'demo-disaster@example.invalid', 'D019', 'Disaster Management Cell', 'Duty Officer'),
  ('AMC-FO-D020', 'District Grievance Coordination Cell - Duty Officer (Demo)', '^District Grievance Coordination Cell$', 'demo-grievance@example.invalid', 'D020', 'District Grievance Coordination Cell', 'Duty Officer'),
  ('AMC-FO-D021', 'Road Inspection Cell - Duty Officer (Demo)', '^Road Inspection Cell$', 'D021@example.invalid', 'D021', 'Road Inspection Cell', 'Duty Officer'),
  ('AMC-FO-D022', 'Water Operations Cell - Duty Officer (Demo)', '^Water Operations Cell$', 'D022@example.invalid', 'D022', 'Water Operations Cell', 'Duty Officer'),
  ('AMC-FO-D023', 'Sewer Maintenance Cell - Duty Officer (Demo)', '^Sewer Maintenance Cell$', 'D023@example.invalid', 'D023', 'Sewer Maintenance Cell', 'Duty Officer'),
  ('AMC-FO-D024', 'Urban Forestry Cell - Duty Officer (Demo)', '^Urban Forestry Cell$', 'D024@example.invalid', 'D024', 'Urban Forestry Cell', 'Duty Officer'),
  ('AMC-FO-D025', 'Accessibility Cell - Duty Officer (Demo)', '^Accessibility Cell$', 'D025@example.invalid', 'D025', 'Accessibility Cell', 'Duty Officer'),
  ('AMC-FO-D026', 'Health Inspection Cell - Duty Officer (Demo)', '^Health Inspection Cell$', 'D026@example.invalid', 'D026', 'Health Inspection Cell', 'Duty Officer'),
  ('AMC-FO-D027', 'Digital Services Cell - Duty Officer (Demo)', '^Digital Services Cell$', 'D027@example.invalid', 'D027', 'Digital Services Cell', 'Duty Officer'),
  ('AMC-FO-D028', 'Traffic Engineering Cell - Duty Officer (Demo)', '^Traffic Engineering Cell$', 'D028@example.invalid', 'D028', 'Traffic Engineering Cell', 'Duty Officer')
ON CONFLICT (staff_id) DO UPDATE SET
  department_id = COALESCE(public.officers.department_id, EXCLUDED.department_id),
  department_name = COALESCE(public.officers.department_name, EXCLUDED.department_name),
  designation = COALESCE(public.officers.designation, EXCLUDED.designation);

-- Backfill department linkage for the 4 legacy field officers (without touching passcode_hash or active)
UPDATE public.officers SET department_id = 'D005', department_name = 'Electricity Distribution Department', designation = COALESCE(designation, 'Field Officer') WHERE staff_id = 'AMC-FO-1001' AND department_id IS NULL;
UPDATE public.officers SET department_id = 'D002', department_name = 'Water Supply Department', designation = COALESCE(designation, 'Field Officer') WHERE staff_id = 'AMC-FO-1002' AND department_id IS NULL;
UPDATE public.officers SET department_id = 'D001', department_name = 'Public Works Department', designation = COALESCE(designation, 'Field Officer') WHERE staff_id = 'AMC-FO-1003' AND department_id IS NULL;
UPDATE public.officers SET department_id = 'D003', department_name = 'Sanitation Department', designation = COALESCE(designation, 'Field Officer') WHERE staff_id = 'AMC-FO-1004' AND department_id IS NULL;

-- 6. Additive routing & officer assignment columns on public.tickets
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS assigned_officer_id TEXT REFERENCES public.officers(staff_id),
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS assignment_status TEXT NOT NULL DEFAULT 'ASSIGNED',
  ADD COLUMN IF NOT EXISTS routing_error TEXT;
CREATE INDEX IF NOT EXISTS idx_tickets_assigned_officer_status ON public.tickets(assigned_officer_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_assignment_status ON public.tickets(assignment_status);
CREATE INDEX IF NOT EXISTS idx_tickets_dept_id ON public.tickets(department_id);

-- Sync existing tickets officer_staff_id -> assigned_officer_id without altering historical assignments
UPDATE public.tickets
   SET assigned_officer_id = officer_staff_id,
       assignment_status = CASE WHEN officer_staff_id IS NOT NULL THEN 'ASSIGNED' ELSE 'UNASSIGNED' END,
       assigned_at = COALESCE(assigned_at, created_at)
 WHERE assigned_officer_id IS NULL AND officer_staff_id IS NOT NULL;

-- 7. Additive officer tracking columns on public.department_assignment_history
ALTER TABLE public.department_assignment_history
  ADD COLUMN IF NOT EXISTS previous_officer_id TEXT,
  ADD COLUMN IF NOT EXISTS previous_officer_name TEXT,
  ADD COLUMN IF NOT EXISTS new_officer_id TEXT,
  ADD COLUMN IF NOT EXISTS new_officer_name TEXT;
ALTER TABLE public.department_assignment_history ENABLE ROW LEVEL SECURITY;

-- 8. Add safe RLS policies so anon browser clients cannot bypass backend API authorization
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='departments' AND policyname='departments_service_only') THEN
    CREATE POLICY departments_service_only ON public.departments FOR ALL USING (current_role IN ('postgres','service_role')) WITH CHECK (current_role IN ('postgres','service_role'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='complaint_categories' AND policyname='complaint_categories_service_only') THEN
    CREATE POLICY complaint_categories_service_only ON public.complaint_categories FOR ALL USING (current_role IN ('postgres','service_role')) WITH CHECK (current_role IN ('postgres','service_role'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='department_assignment_history' AND policyname='dept_assign_hist_service_only') THEN
    CREATE POLICY dept_assign_hist_service_only ON public.department_assignment_history FOR ALL USING (current_role IN ('postgres','service_role')) WITH CHECK (current_role IN ('postgres','service_role'));
  END IF;
END $$;

-- 9. Update assign_officer() trigger so explicit backend routing (including UNASSIGNED and PENDING_ADMIN_REVIEW)
--    is preserved instead of overwritten, while direct SQL inserts still balance workload cleanly.
CREATE OR REPLACE FUNCTION public.assign_officer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o public.officers;
BEGIN
  -- Respect explicit backend routing decisions (Cases A, B, C)
  IF TG_OP = 'INSERT' AND (NEW.officer_staff_id IS NOT NULL OR NEW.assigned_officer_id IS NOT NULL OR NEW.assignment_status IN ('UNASSIGNED', 'PENDING_ADMIN_REVIEW')) THEN
    NEW.officer_staff_id := COALESCE(NEW.officer_staff_id, NEW.assigned_officer_id);
    NEW.assigned_officer_id := COALESCE(NEW.assigned_officer_id, NEW.officer_staff_id);
    IF NEW.officer_staff_id IS NOT NULL AND NEW.assigned_at IS NULL THEN
      NEW.assigned_at := NOW();
    END IF;
    RETURN NEW;
  END IF;

  -- On UPDATE, skip unless department actually changed and backend did not already assign an officer
  IF TG_OP = 'UPDATE' AND (NEW.department IS NOT DISTINCT FROM OLD.department OR NEW.officer_staff_id IS DISTINCT FROM OLD.officer_staff_id OR NEW.assigned_officer_id IS DISTINCT FROM OLD.assigned_officer_id OR NEW.assignment_status IN ('UNASSIGNED', 'PENDING_ADMIN_REVIEW')) THEN
    NEW.officer_staff_id := COALESCE(NEW.officer_staff_id, NEW.assigned_officer_id);
    NEW.assigned_officer_id := COALESCE(NEW.assigned_officer_id, NEW.officer_staff_id);
    RETURN NEW;
  END IF;

  -- Direct SQL fallback: pick active, available officer in matching department with lowest open workload
  PERFORM pg_advisory_xact_lock(814003);
  SELECT f.* INTO o FROM public.officers f
   WHERE f.active AND f.available
     AND ((NEW.department_id IS NOT NULL AND f.department_id = NEW.department_id)
          OR (NEW.department_id IS NULL AND NEW.department ~* f.department_pattern))
   ORDER BY (SELECT COUNT(*) FROM public.tickets t WHERE COALESCE(t.assigned_officer_id, t.officer_staff_id) = f.staff_id
              AND t.status NOT IN ('Pending Verification','Verified Fixed','Resolved')),
            f.last_assigned_at NULLS FIRST, f.staff_id
   LIMIT 1;
  NEW.officer_staff_id := o.staff_id;
  NEW.assigned_officer_id := o.staff_id;
  NEW.officer := COALESCE(o.name, 'Unassigned (pending assignment)');
  NEW.assignment_status := CASE WHEN o.staff_id IS NOT NULL THEN 'ASSIGNED' ELSE 'UNASSIGNED' END;
  IF o.staff_id IS NOT NULL THEN
    NEW.assigned_at := NOW();
    UPDATE public.officers SET last_assigned_at = clock_timestamp() WHERE staff_id = o.staff_id;
  END IF;
  RETURN NEW;
END $$;

-- 10. Keep officer_assignment_history synced with COALESCE(assigned_officer_id, officer_staff_id)
CREATE OR REPLACE FUNCTION public.log_officer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.officer_assignment_history(ticket_id, new_staff_id) VALUES (NEW.id, COALESCE(NEW.assigned_officer_id, NEW.officer_staff_id));
  ELSIF COALESCE(NEW.assigned_officer_id, NEW.officer_staff_id) IS DISTINCT FROM COALESCE(OLD.assigned_officer_id, OLD.officer_staff_id) THEN
    INSERT INTO public.officer_assignment_history(ticket_id, previous_staff_id, new_staff_id) VALUES (NEW.id, COALESCE(OLD.assigned_officer_id, OLD.officer_staff_id), COALESCE(NEW.assigned_officer_id, NEW.officer_staff_id));
  END IF;
  RETURN NULL;
END $$;

-- Ensure triggers exist without removing existing table data
DROP TRIGGER IF EXISTS trg_assign_officer ON public.tickets;
CREATE TRIGGER trg_assign_officer BEFORE INSERT OR UPDATE OF department ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.assign_officer();
DROP TRIGGER IF EXISTS trg_log_officer ON public.tickets;
CREATE TRIGGER trg_log_officer AFTER INSERT OR UPDATE ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.log_officer();
