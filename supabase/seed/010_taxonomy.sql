-- The approved launch taxonomy.
--
-- Generated from src/modules/content/taxonomy.ts, which is the reviewed
-- source. Re-running this is safe: it updates names and descriptions and
-- adds anything missing, and never deletes.
--
-- Applied with a privileged client. The everyday route is upsert_category
-- and upsert_topic, which check the caller's role and write an audit entry.

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('technology-and-ai', 'Technology and AI', 'How the tools shaping your work actually function, and how to use them well.', 0, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'technology-and-ai'), 'ai-foundations', 'AI foundations', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'technology-and-ai'), 'working-with-ai-tools', 'Working with AI tools', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'technology-and-ai'), 'software-and-building', 'Software and building', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'technology-and-ai'), 'data-and-privacy', 'Data and privacy', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'technology-and-ai'), 'security-basics', 'Security basics', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('career-development', 'Career Development', 'Finding, choosing and growing in work that suits you.', 1, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'career-development'), 'job-search', 'Job search', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'career-development'), 'interviews', 'Interviews', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'career-development'), 'negotiation', 'Negotiation', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'career-development'), 'management-and-leadership', 'Management and leadership', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'career-development'), 'career-changes', 'Career changes', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('entrepreneurship', 'Entrepreneurship', 'Starting something small and finding out whether it works.', 2, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'entrepreneurship'), 'finding-an-idea', 'Finding an idea', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'entrepreneurship'), 'talking-to-customers', 'Talking to customers', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'entrepreneurship'), 'pricing-and-revenue', 'Pricing and revenue', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'entrepreneurship'), 'marketing-basics', 'Marketing basics', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'entrepreneurship'), 'running-a-small-business', 'Running a small business', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('personal-finance', 'Personal Finance', 'Understanding money well enough to make your own decisions.', 3, true)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'personal-finance'), 'budgeting', 'Budgeting', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'personal-finance'), 'debt-and-credit', 'Debt and credit', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'personal-finance'), 'saving-and-investing-basics', 'Saving and investing basics', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'personal-finance'), 'tax-and-pensions-uk', 'Tax and pensions (UK)', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'personal-finance'), 'avoiding-scams', 'Avoiding scams', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('productivity', 'Productivity', 'Getting the things that matter done, without theatre.', 4, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'productivity'), 'attention-and-focus', 'Attention and focus', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'productivity'), 'planning-and-prioritising', 'Planning and prioritising', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'productivity'), 'habits', 'Habits', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'productivity'), 'note-taking', 'Note taking', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'productivity'), 'meetings-and-email', 'Meetings and email', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('communication', 'Communication', 'Being understood, in writing and in the room.', 5, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'communication'), 'clear-writing', 'Clear writing', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'communication'), 'speaking-and-presenting', 'Speaking and presenting', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'communication'), 'difficult-conversations', 'Difficult conversations', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'communication'), 'listening', 'Listening', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'communication'), 'persuasion-and-influence', 'Persuasion and influence', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('health-and-wellbeing', 'Health and Wellbeing', 'Practical, evidence-led basics for sleep, movement and mind.', 6, true)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'health-and-wellbeing'), 'sleep', 'Sleep', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'health-and-wellbeing'), 'movement-and-strength', 'Movement and strength', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'health-and-wellbeing'), 'nutrition-basics', 'Nutrition basics', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'health-and-wellbeing'), 'stress-and-mood', 'Stress and mood', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'health-and-wellbeing'), 'screens-and-attention', 'Screens and attention', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('learning-how-to-learn', 'Learning How to Learn', 'Methods that make everything else on VSHARES stick.', 7, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'learning-how-to-learn'), 'memory-and-recall', 'Memory and recall', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'learning-how-to-learn'), 'spaced-repetition', 'Spaced repetition', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'learning-how-to-learn'), 'deliberate-practice', 'Deliberate practice', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'learning-how-to-learn'), 'reading-and-comprehension', 'Reading and comprehension', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'learning-how-to-learn'), 'study-planning', 'Study planning', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('mathematics', 'Mathematics', 'Numbers, shapes and reasoning, from counting to proof, with the why as well as the how.', 8, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'mathematics'), 'number-sense', 'Number sense', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'mathematics'), 'measurement-and-estimation', 'Measurement and estimation', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'mathematics'), 'algebra-and-patterns', 'Algebra and patterns', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'mathematics'), 'geometry-and-space', 'Geometry and space', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'mathematics'), 'probability-and-statistics', 'Probability and statistics', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'mathematics'), 'logic-and-proof', 'Logic and proof', 5)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('english-and-languages', 'English and Languages', 'Reading, writing and speaking well, in English and in other languages.', 9, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'english-and-languages'), 'reading-skills', 'Reading skills', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'english-and-languages'), 'grammar-and-punctuation', 'Grammar and punctuation', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'english-and-languages'), 'vocabulary', 'Vocabulary', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'english-and-languages'), 'creative-writing', 'Creative writing', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'english-and-languages'), 'learning-a-language', 'Learning a language', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('science', 'Science', 'How the natural world works, and how anyone could check.', 10, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'science'), 'physics', 'Physics', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'science'), 'chemistry', 'Chemistry', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'science'), 'biology', 'Biology', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'science'), 'earth-and-environment', 'Earth and environment', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'science'), 'astronomy-and-space', 'Astronomy and space', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'science'), 'how-science-works', 'How science works', 5)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('engineering', 'Engineering', 'How things are designed, built, tested and made to last.', 11, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'engineering'), 'design-and-testing', 'Design and testing', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'engineering'), 'structures-and-materials', 'Structures and materials', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'engineering'), 'machines-and-mechanisms', 'Machines and mechanisms', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'engineering'), 'electronics-and-circuits', 'Electronics and circuits', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'engineering'), 'energy-systems', 'Energy systems', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('sport', 'Sport', 'The skills, rules, tactics and history of sport, for playing and for watching.', 12, true)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'sport'), 'training-and-technique', 'Training and technique', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'sport'), 'rules-and-tactics', 'Rules and tactics', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'sport'), 'teamwork-in-sport', 'Teamwork in sport', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'sport'), 'history-of-sport', 'History of sport', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('cooking', 'Cooking', 'Feeding yourself and other people well, safely and without waste.', 13, true)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'cooking'), 'kitchen-basics', 'Kitchen basics', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'cooking'), 'food-safety', 'Food safety', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'cooking'), 'everyday-meals', 'Everyday meals', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'cooking'), 'baking', 'Baking', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'cooking'), 'food-science', 'The science of cooking', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('history', 'History', 'What happened, how we know, and what people still disagree about.', 14, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'history'), 'ancient-worlds', 'Ancient worlds', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'history'), 'people-and-ideas', 'People and ideas', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'history'), 'social-history', 'Everyday life in the past', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'history'), 'modern-history', 'Modern history', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'history'), 'working-with-evidence', 'Working with evidence', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('culture-and-society', 'Culture and Society', 'How people live, believe, celebrate and organise themselves around the world.', 15, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'culture-and-society'), 'world-cultures', 'World cultures', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'culture-and-society'), 'philosophy-and-ethics', 'Philosophy and ethics', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'culture-and-society'), 'religions-and-beliefs', 'Religions and beliefs', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'culture-and-society'), 'citizenship', 'Citizenship', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'culture-and-society'), 'geography-and-places', 'Geography and places', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('arts', 'Arts', 'Making and understanding pictures, music, stories, film and performance.', 16, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'arts'), 'drawing-and-painting', 'Drawing and painting', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'arts'), 'music', 'Music', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'arts'), 'photography-and-film', 'Photography and film', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'arts'), 'design-and-craft', 'Design and craft', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'arts'), 'literature-and-theatre', 'Literature and theatre', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('trades-and-making', 'Trades and Making', 'Practical skills with tools, materials and buildings, and knowing when to call a professional.', 17, true)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'trades-and-making'), 'tools-and-safety', 'Tools and safety', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'trades-and-making'), 'woodwork', 'Woodwork', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'trades-and-making'), 'home-repair', 'Home repair', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'trades-and-making'), 'growing-and-gardening', 'Growing and gardening', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'trades-and-making'), 'sewing-and-mending', 'Sewing and mending', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.categories (slug, name, description, sort_order, is_high_impact)
values ('life-skills', 'Life Skills', 'The everyday things nobody quite teaches you.', 18, false)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    sort_order = excluded.sort_order,
    is_high_impact = excluded.is_high_impact;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'life-skills'), 'everyday-admin', 'Everyday admin', 0)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'life-skills'), 'problem-solving', 'Problem solving', 1)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'life-skills'), 'resilience', 'Resilience', 2)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'life-skills'), 'relationships-and-boundaries', 'Relationships and boundaries', 3)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;

insert into public.topics (category_id, slug, name, sort_order)
values ((select id from public.categories where slug = 'life-skills'), 'travel-and-getting-around', 'Travel and getting around', 4)
on conflict (slug) do update
set name = excluded.name, sort_order = excluded.sort_order;
