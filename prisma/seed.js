import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function todayAt(hour, minute = 0) {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

async function main() {
  const passwordHash = await bcrypt.hash('Leads@1234', 10);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@leadscrm.com' },
    update: { emailVerified: true },
    create: {
      name: 'Leads Admin Control',
      email: 'admin@leadscrm.com',
      emailVerified: true,
      passwordHash,
      role: 'ADMIN',
      phone: '+91 98400 00001',
    },
  });

  const priya = await prisma.user.upsert({
    where: { email: 'priya@leadscrm.com' },
    update: { emailVerified: true },
    create: {
      name: 'Telecaller 1 - Priya',
      email: 'priya@leadscrm.com',
      emailVerified: true,
      passwordHash,
      role: 'TELECALLER',
      phone: '+91 98400 00002',
    },
  });

  const karthik = await prisma.user.upsert({
    where: { email: 'karthik@leadscrm.com' },
    update: { emailVerified: true },
    create: {
      name: 'Telecaller 2 - Karthik',
      email: 'karthik@leadscrm.com',
      emailVerified: true,
      passwordHash,
      role: 'TELECALLER',
      phone: '+91 98400 00003',
    },
  });

  // Ensure Better Auth credential accounts exist for seeded users
  for (const seededUser of [admin, priya, karthik]) {
    const existingAccount = await prisma.account.findFirst({
      where: {
        userId: seededUser.id,
        providerId: 'credential',
      },
    });
    if (!existingAccount) {
      await prisma.account.create({
        data: {
          accountId: String(seededUser.id),
          providerId: 'credential',
          userId: seededUser.id,
          password: passwordHash,
        },
      });
    }
  }

  const existingLeads = await prisma.lead.count();
  if (existingLeads === 0) {
    const l1 = await prisma.lead.create({
      data: {
        leadCode: 'LEAD-1001',
        name: 'Vikramaditya Nair',
        phone: '+91 98401 55210',
        propertyInterest: 'Enterprise CRM Suite',
        budget: '₹2,50,000',
        location: 'Chennai',
        source: 'Website Inquiry',
        status: 'FOLLOW_UP',
        assignedToId: priya.id,
        nextFollowUp: todayAt(16, 30),
      },
    });

    const l2 = await prisma.lead.create({
      data: {
        leadCode: 'LEAD-1002',
        name: 'Meenakshi Sundaram',
        phone: '+91 98842 11904',
        propertyInterest: 'Annual Support & Onboarding',
        budget: '₹1,80,000',
        location: 'Bengaluru',
        source: 'Referral',
        status: 'SITE_VISIT',
        assignedToId: priya.id,
        nextFollowUp: todayAt(17, 0),
      },
    });

    await prisma.lead.create({
      data: {
        leadCode: 'LEAD-1003',
        name: 'Rohan Deshmukh',
        phone: '+91 99620 77412',
        propertyInterest: 'Digital Marketing Retainer',
        budget: '₹75,000',
        location: 'Mumbai',
        source: 'Meta Lead Ad',
        status: 'NEW',
        assignedToId: karthik.id,
      },
    });

    const l4 = await prisma.lead.create({
      data: {
        leadCode: 'LEAD-1004',
        name: 'Dr. Kavitha Rajan',
        phone: '+91 94440 88321',
        propertyInterest: 'Custom Web Portal',
        budget: '₹4,50,000',
        location: 'Hyderabad',
        source: 'Website Inquiry',
        status: 'INTERESTED',
        assignedToId: karthik.id,
        nextFollowUp: todayAt(15, 0),
      },
    });

    const l5 = await prisma.lead.create({
      data: {
        leadCode: 'LEAD-1005',
        name: 'Siddharth Malhotra',
        phone: '+91 97909 34119',
        propertyInterest: 'Team Training Package',
        budget: '₹95,000',
        location: 'Pune',
        source: 'Google Ads',
        status: 'CLOSED',
        assignedToId: priya.id,
      },
    });

    await prisma.lead.createMany({
      data: [
        {
          leadCode: 'LEAD-1006',
          name: 'Anandhi Krishnan',
          phone: '+91 98410 66290',
          propertyInterest: 'Cloud Migration Plan',
          budget: '₹3,20,000',
          location: 'Coimbatore',
          source: 'CSV Import',
          status: 'NEW',
        },
        {
          leadCode: 'LEAD-1007',
          name: 'Prashanth Venkat',
          phone: '+91 95001 44820',
          propertyInterest: 'Business Consulting',
          budget: '₹1,20,000',
          location: 'Chennai',
          source: 'CSV Import',
          status: 'NEW',
        },
      ],
    });

    await prisma.callLog.createMany({
      data: [
        {
          leadId: l1.id,
          agentId: priya.id,
          agentName: priya.name,
          statusAfter: 'FOLLOW_UP',
          duration: '03:18',
          note: 'Discussed Enterprise plan pricing. Client wants a callback today evening after team review.',
        },
        {
          leadId: l2.id,
          agentId: priya.id,
          agentName: priya.name,
          statusAfter: 'SITE_VISIT',
          duration: '04:42',
          note: 'Confirmed product walkthrough & demo meeting tomorrow. Calendar invite sent.',
        },
        {
          leadId: l4.id,
          agentId: karthik.id,
          agentName: karthik.name,
          statusAfter: 'INTERESTED',
          duration: '05:10',
          note: 'Looking for custom dashboard with role-based access. Shared proposal PDF on WhatsApp.',
        },
        {
          leadId: l5.id,
          agentId: priya.id,
          agentName: priya.name,
          statusAfter: 'CLOSED',
          duration: '06:05',
          note: 'Advance payment received and onboarding kickoff scheduled for next week.',
        },
      ],
    });
  }

  console.log(`Seeded Leads CRM (Admin ID: ${admin.id})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
