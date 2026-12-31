export interface ThanaGeo {
  name: string;
  nameBn: string;
  aliases?: string[];
  isCityArea?: boolean;
  isDhakaCity?: boolean;
  isSubDhaka?: boolean;
}

export interface DivisionGeo {
  name: string;
  nameBn: string;
  aliases?: string[];
}

export interface DistrictGeo {
  name: string;
  nameBn: string;
  division: string;
  divisionBn: string;
  aliases?: string[];
  isCityCorporation?: boolean;
  isDhakaCity?: boolean;
  isSubDhaka?: boolean;
  thanas: ThanaGeo[];
}

export interface CityCorporationGeo {
  name: string;
  nameBn: string;
  district: string;
  division: string;
}

export const BANGLADESH_DIVISIONS: DivisionGeo[] = [
  { name: 'Dhaka', nameBn: 'ঢাকা', aliases: ['ঢাকা বিভাগ'] },
  { name: 'Chattogram', nameBn: 'চট্টগ্রাম', aliases: ['Chittagong', 'চট্টগ্রাম বিভাগ'] },
  { name: 'Rajshahi', nameBn: 'রাজশাহী', aliases: ['রাজশাহী বিভাগ'] },
  { name: 'Khulna', nameBn: 'খুলনা', aliases: ['খুলনা বিভাগ'] },
  { name: 'Sylhet', nameBn: 'সিলেট', aliases: ['সিলেট বিভাগ'] },
  { name: 'Barishal', nameBn: 'বরিশাল', aliases: ['Barisal', 'বরিশাল বিভাগ'] },
  { name: 'Rangpur', nameBn: 'রংপুর', aliases: ['রংপুর বিভাগ'] },
  { name: 'Mymensingh', nameBn: 'ময়মনসিংহ', aliases: ['ময়মনসিংহ বিভাগ'] },
];

export const BANGLADESH_CITY_CORPORATIONS: CityCorporationGeo[] = [
  { name: 'Dhaka North & South City', nameBn: 'ঢাকা উত্তর ও দক্ষিণ সিটি কর্পোরেশন', district: 'Dhaka', division: 'Dhaka' },
  { name: 'Gazipur City', nameBn: 'গাজীপুর সিটি কর্পোরেশন', district: 'Gazipur', division: 'Dhaka' },
  { name: 'Narayanganj City', nameBn: 'নারায়ণগঞ্জ সিটি কর্পোরেশন', district: 'Narayanganj', division: 'Dhaka' },
  { name: 'Chattogram City', nameBn: 'চট্টগ্রাম সিটি কর্পোরেশন', district: 'Chittagong', division: 'Chattogram' },
  { name: 'Cumilla City', nameBn: 'কুমিল্লা সিটি কর্পোরেশন', district: 'Comilla', division: 'Chattogram' },
  { name: 'Rajshahi City', nameBn: 'রাজশাহী সিটি কর্পোরেশন', district: 'Rajshahi', division: 'Rajshahi' },
  { name: 'Khulna City', nameBn: 'খুলনা সিটি কর্পোরেশন', district: 'Khulna', division: 'Khulna' },
  { name: 'Sylhet City', nameBn: 'সিলেট সিটি কর্পোরেশন', district: 'Sylhet', division: 'Sylhet' },
  { name: 'Barishal City', nameBn: 'বরিশাল সিটি কর্পোরেশন', district: 'Barisal', division: 'Barishal' },
  { name: 'Rangpur City', nameBn: 'রংপুর সিটি কর্পোরেশন', district: 'Rangpur', division: 'Rangpur' },
  { name: 'Mymensingh City', nameBn: 'ময়মনসিংহ সিটি কর্পোরেশন', district: 'Mymensingh', division: 'Mymensingh' },
];

export const BANGLADESH_DISTRICTS: DistrictGeo[] = [
  // -------------------------------------------------------------
  // 1. DHAKA DIVISION (১৩টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Dhaka',
    nameBn: 'ঢাকা',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    aliases: ['Dhaka City', 'ঢাকা শহর', 'ঢাকা মেট্রো'],
    isCityCorporation: true,
    thanas: [
      { name: 'Mirpur', nameBn: 'মিরপুর', aliases: ['Mirpur 1', 'Mirpur 10', 'Mirpur 11', 'Mirpur 12', 'Pallabi', 'পল্লবী'], isDhakaCity: true, isCityArea: true },
      { name: 'Dhanmondi', nameBn: 'ধানমন্ডি', aliases: ['Jigatola', 'ঝিগাতলা', 'Sankar'], isDhakaCity: true, isCityArea: true },
      { name: 'Gulshan', nameBn: 'গুলশান', aliases: ['Gulshan 1', 'Gulshan 2', 'Niketon', 'নিকেতন'], isDhakaCity: true, isCityArea: true },
      { name: 'Banani', nameBn: 'বনানী', aliases: ['Banani DOHS'], isDhakaCity: true, isCityArea: true },
      { name: 'Baridhara', nameBn: 'বারিধারা', aliases: ['Baridhara DOHS'], isDhakaCity: true, isCityArea: true },
      { name: 'Uttara', nameBn: 'উত্তরা', aliases: ['Uttara Sector', 'Diabari'], isDhakaCity: true, isCityArea: true },
      { name: 'Mohammadpur', nameBn: 'মোহাম্মদপুর', aliases: ['Lalmatia', 'লালমাটিয়া'], isDhakaCity: true, isCityArea: true },
      { name: 'Bosila', nameBn: 'বসিলা', aliases: ['Mohammadpur Bosila'], isDhakaCity: true, isCityArea: true },
      { name: 'Adabor', nameBn: 'আদাবর', aliases: ['Ring Road'], isDhakaCity: true, isCityArea: true },
      { name: 'Shyamoli', nameBn: 'শ্যামলী', aliases: ['Kallyanpur', 'কল্যাণপুর', 'College Gate'], isDhakaCity: true, isCityArea: true },
      { name: 'Badda', nameBn: 'বাড্ডা', aliases: ['Middle Badda', 'North Badda', 'Merul Badda'], isDhakaCity: true, isCityArea: true },
      { name: 'Mohakhali', nameBn: 'মহাখালী', aliases: ['Mohakhali DOHS', 'Wireless'], isDhakaCity: true, isCityArea: true },
      { name: 'Motijheel', nameBn: 'মতিঝিল', aliases: ['Arambagh', 'Fakirapool', 'Kamalapur'], isDhakaCity: true, isCityArea: true },
      { name: 'Paltan', nameBn: 'পল্টন', aliases: ['Purana Paltan', 'Naya Paltan', 'Segunbagicha', 'Kakrail'], isDhakaCity: true, isCityArea: true },
      { name: 'Ramna', nameBn: 'রমনা', aliases: ['Eskaton', 'Moghbazar', 'মগবাজার', 'Baily Road'], isDhakaCity: true, isCityArea: true },
      { name: 'Jatrabari', nameBn: 'যাত্রাবাড়ী', aliases: ['Dania', 'Sayedabad'], isDhakaCity: true, isCityArea: true },
      { name: 'Rayerbagh', nameBn: 'রায়েরবাগ', aliases: ['Shanir Akhra', 'শনির আখড়া', 'Matuail'], isDhakaCity: true, isCityArea: true },
      { name: 'Khilgaon', nameBn: 'খিলগাঁও', aliases: ['Basabo', 'বাসাবো', 'Taltola'], isDhakaCity: true, isCityArea: true },
      { name: 'Rampura', nameBn: 'রামপুরা', aliases: ['Banasree', 'বনশ্রী', 'Aftabnagar'], isDhakaCity: true, isCityArea: true },
      { name: 'Malibagh', nameBn: 'মালিবাগ', aliases: ['Shantinagar', 'শান্তিনগর', 'Mouchak'], isDhakaCity: true, isCityArea: true },
      { name: 'Farmgate / Tejgaon', nameBn: 'ফার্মগেট / তেজগাঁও', aliases: ['Farmgate', 'Tejgaon', 'Indira Road', 'Karwan Bazar'], isDhakaCity: true, isCityArea: true },
      { name: 'Tejgaon Industrial Area', nameBn: 'তেজগাঁও শিল্পাঞ্চল', aliases: ['Nabisco', 'Kunipara'], isDhakaCity: true, isCityArea: true },
      { name: 'Sher-e-Bangla Nagar', nameBn: 'শের-ই-বাংলা নগর', aliases: ['Agargaon', 'আগারগাঁও'], isDhakaCity: true, isCityArea: true },
      { name: 'Bashundhara R/A', nameBn: 'বসুন্ধরা আ/এ', aliases: ['Bashundhara', 'Nadda'], isDhakaCity: true, isCityArea: true },
      { name: 'Old Dhaka (Puran Dhaka)', nameBn: 'পুরান ঢাকা', aliases: ['Puran Dhaka', 'Sadarghat', 'Tanti Bazar'], isDhakaCity: true, isCityArea: true },
      { name: 'Kotwali', nameBn: 'কোতোয়ালী', aliases: ['Babu Bazar', 'Islampur'], isDhakaCity: true, isCityArea: true },
      { name: 'Wari', nameBn: 'ওয়ারী', aliases: ['Tikatuli', 'Rankin Street'], isDhakaCity: true, isCityArea: true },
      { name: 'Gandaria', nameBn: 'গেণ্ডারিয়া', aliases: ['Jurain', 'Dholaikhal'], isDhakaCity: true, isCityArea: true },
      { name: 'Sutrapur', nameBn: 'সূত্রাপুর', aliases: ['Laxmibazar'], isDhakaCity: true, isCityArea: true },
      { name: 'Bangshal', nameBn: 'বংশাল', aliases: ['Nawabpur'], isDhakaCity: true, isCityArea: true },
      { name: 'Chawkbazar', nameBn: 'চকবাজার', isDhakaCity: true, isCityArea: true },
      { name: 'Lalbagh', nameBn: 'লালবাগ', aliases: ['Azimpur', 'আজিমপুর'], isDhakaCity: true, isCityArea: true },
      { name: 'Hazaribagh', nameBn: 'হাজারীবাগ', aliases: ['Rayer Bazar'], isDhakaCity: true, isCityArea: true },
      { name: 'Kamrangirchar', nameBn: 'কামরাঙ্গীরচর', isDhakaCity: true, isCityArea: true },
      { name: 'New Market', nameBn: 'নিউ মার্কেট', aliases: ['Elephant Road', 'Nilkhet', 'Azimpur'], isDhakaCity: true, isCityArea: true },
      { name: 'Shahbagh', nameBn: 'শাহবাগ', aliases: ['Katabon', 'DU'], isDhakaCity: true, isCityArea: true },
      { name: 'Cantonment', nameBn: 'ক্যান্টনমেন্ট', aliases: ['Kurmitola', 'Matikata'], isDhakaCity: true, isCityArea: true },
      { name: 'Kafrul', nameBn: 'কাফরুল', aliases: ['Ibrahimpur', 'Shewrapara', 'Kazipara'], isDhakaCity: true, isCityArea: true },
      { name: 'Vasantek', nameBn: 'ভাসানটেক', aliases: ['Bhashantek'], isDhakaCity: true, isCityArea: true },
      { name: 'Darus Salam', nameBn: 'দারুস সালাম', aliases: ['Gabtoli', 'গাবতলী', 'Technical'], isDhakaCity: true, isCityArea: true },
      { name: 'Shah Ali', nameBn: 'শাহ আলী', isDhakaCity: true, isCityArea: true },
      { name: 'Turag', nameBn: 'তুরাগ', isDhakaCity: true, isCityArea: true },
      { name: 'Uttarkhan', nameBn: 'উত্তরখান', isDhakaCity: true, isCityArea: true },
      { name: 'Dakshinkhan', nameBn: 'দক্ষিণখান', isDhakaCity: true, isCityArea: true },
      { name: 'Airport', nameBn: 'বিমানবন্দর', aliases: ['Hazrat Shahjalal Airport'], isDhakaCity: true, isCityArea: true },
      { name: 'Khilkhet', nameBn: 'খিলক্ষেত', aliases: ['Nikunja', 'নিকুঞ্জ'], isDhakaCity: true, isCityArea: true },
      { name: 'Bhatara', nameBn: 'ভাটারা', aliases: ['Vatara', 'Kuril', 'Notun Bazar'], isDhakaCity: true, isCityArea: true },
      { name: 'Hatirjheel', nameBn: 'হাতিরঝিল', isDhakaCity: true, isCityArea: true },
      { name: 'Demra', nameBn: 'ডেমরা', aliases: ['Sarulia', 'Staff Quarter'], isDhakaCity: true, isCityArea: true },
      { name: 'Kadamtali', nameBn: 'কদমতলী', isDhakaCity: true, isCityArea: true },
      { name: 'Shyampur', nameBn: 'শ্যামপুর', aliases: ['Postogola', 'পোস্তগোলা'], isDhakaCity: true, isCityArea: true },
      { name: 'Mugda', nameBn: 'মুগদা', isDhakaCity: true, isCityArea: true },
      { name: 'Sabujbagh', nameBn: 'সবুজবাগ', isDhakaCity: true, isCityArea: true },
      { name: 'Savar', nameBn: 'সাভার', aliases: ['Savar Bazar', 'Bank Town', 'Hemayetpur'], isSubDhaka: true },
      { name: 'Ashulia', nameBn: 'আশুলিয়া', aliases: ['DEPZ', 'Zirabo', 'Baipail'], isSubDhaka: true },
      { name: 'Dhamrai', nameBn: 'ধামরাই', isSubDhaka: true },
      { name: 'Keraniganj', nameBn: 'কেরানীগঞ্জ', aliases: ['South Keraniganj', 'Zinjira', 'Hasnabad'], isSubDhaka: true },
      { name: 'Nawabganj', nameBn: 'নবাবগঞ্জ' },
      { name: 'Dohar', nameBn: 'দোহার' },
    ],
  },
  {
    name: 'Gazipur',
    nameBn: 'গাজীপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    aliases: ['Gazipur City', 'গাজীপুর সিটি'],
    isCityCorporation: true,
    isSubDhaka: true,
    thanas: [
      { name: 'Gazipur Sadar', nameBn: 'গাজীপুর সদর', aliases: ['Joydebpur', 'জয়দেবপুর', 'Chowrasta'], isSubDhaka: true, isCityArea: true },
      { name: 'Tongi', nameBn: 'টঙ্গী', aliases: ['Tongi East', 'Tongi West', 'College Gate', 'Board Bazar'], isSubDhaka: true, isCityArea: true },
      { name: 'Konabari', nameBn: 'কোনাবাড়ী', isSubDhaka: true, isCityArea: true },
      { name: 'Kashimpur', nameBn: 'কাশিমপুর', isSubDhaka: true, isCityArea: true },
      { name: 'Gacha', nameBn: 'গাছা', aliases: ['Board Bazar'], isSubDhaka: true, isCityArea: true },
      { name: 'Basan', nameBn: 'বাসন', isSubDhaka: true, isCityArea: true },
      { name: 'Pubail', nameBn: 'পুবাইল', isSubDhaka: true, isCityArea: true },
      { name: 'Kaliakair', nameBn: 'কালিয়াকৈর', aliases: ['Chandra'] },
      { name: 'Sreepur', nameBn: 'শ্রীপুর', aliases: ['Mawna'] },
      { name: 'Kapasia', nameBn: 'কাপাসিয়া' },
      { name: 'Kaliganj', nameBn: 'কালীগঞ্জ' },
    ],
  },
  {
    name: 'Narayanganj',
    nameBn: 'নারায়ণগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    aliases: ['Narayanganj City', 'নারায়ণগঞ্জ সিটি'],
    isCityCorporation: true,
    isSubDhaka: true,
    thanas: [
      { name: 'Narayanganj Sadar', nameBn: 'নারায়ণগঞ্জ সদর', aliases: ['Chashara', 'চাষাঢ়া', 'Khanpur'], isSubDhaka: true, isCityArea: true },
      { name: 'Fatullah', nameBn: 'ফতুল্লা', aliases: ['Signboard', 'Pagla'], isSubDhaka: true, isCityArea: true },
      { name: 'Siddhirganj', nameBn: 'সিদ্ধিরগঞ্জ', aliases: ['Shimrail', 'Chittagong Road'], isSubDhaka: true, isCityArea: true },
      { name: 'Bandar', nameBn: 'বন্দর', isSubDhaka: true, isCityArea: true },
      { name: 'Rupganj', nameBn: 'রূপগঞ্জ', aliases: ['Bhulta', 'Gawsia'] },
      { name: 'Sonargaon', nameBn: 'সোনারগাঁও', aliases: ['Kanchpur', 'কাঁচপুর', 'Mograpara'] },
      { name: 'Araihazar', nameBn: 'আড়াইহাজার' },
    ],
  },
  {
    name: 'Tangail',
    nameBn: 'টাঙ্গাইল',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Tangail Sadar', nameBn: 'টাঙ্গাইল সদর', isCityArea: true },
      { name: 'Mirzapur', nameBn: 'মির্জাপুর' },
      { name: 'Nagarpur', nameBn: 'নাগরপুর' },
      { name: 'Sakhipur', nameBn: 'সখিপুর' },
      { name: 'Basail', nameBn: 'বাসাইল' },
      { name: 'Delduar', nameBn: 'দেলদুয়ার' },
      { name: 'Ghatail', nameBn: 'ঘাটাইল' },
      { name: 'Kalihati', nameBn: 'কালিহাতী', aliases: ['Elenga'] },
      { name: 'Madhupur', nameBn: 'মধুপুর' },
      { name: 'Dhanbari', nameBn: 'ধনবাড়ী' },
      { name: 'Gopalpur', nameBn: 'গোপালপুর' },
      { name: 'Bhuapur', nameBn: 'ভুয়াপুর' },
    ],
  },
  {
    name: 'Kishoreganj',
    nameBn: 'কিশোরগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Kishoreganj Sadar', nameBn: 'কিশোরগঞ্জ সদর', isCityArea: true },
      { name: 'Bhairab', nameBn: 'ভৈরব' },
      { name: 'Bajitpur', nameBn: 'বাজিতপুর' },
      { name: 'Katiadi', nameBn: 'কটিয়াদী' },
      { name: 'Pakundia', nameBn: 'পাকুন্দিয়া' },
      { name: 'Karimganj', nameBn: 'করিমগঞ্জ' },
      { name: 'Tarail', nameBn: 'তাড়াইল' },
      { name: 'Hossainpur', nameBn: 'হোসেনপুর' },
      { name: 'Itna', nameBn: 'ইটনা' },
      { name: 'Mithamain', nameBn: 'মিঠামইন' },
      { name: 'Nikli', nameBn: 'নিকলী' },
      { name: 'Austagram', nameBn: 'অষ্টগ্রাম' },
      { name: 'Kuliarchar', nameBn: 'কুলিয়ারচর' },
    ],
  },
  {
    name: 'Narsingdi',
    nameBn: 'নরসিংদী',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Narsingdi Sadar', nameBn: 'নরসিংদী সদর', aliases: ['Madhabdi'], isCityArea: true },
      { name: 'Palash', nameBn: 'পলাশ', aliases: ['Ghorashal'] },
      { name: 'Shibpur', nameBn: 'শিবপুর' },
      { name: 'Raipura', nameBn: 'রায়পুরা' },
      { name: 'Monohardi', nameBn: 'মনোহরদী' },
      { name: 'Belabo', nameBn: 'বেলাবো' },
    ],
  },
  {
    name: 'Manikganj',
    nameBn: 'মানিকগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Manikganj Sadar', nameBn: 'মানিকগঞ্জ সদর', isCityArea: true },
      { name: 'Singair', nameBn: 'সিংগাইর' },
      { name: 'Saturia', nameBn: 'সাটুরিয়া' },
      { name: 'Shibalaya', nameBn: 'শিবালয়' },
      { name: 'Harirampur', nameBn: 'হরিরামপুর' },
      { name: 'Ghior', nameBn: 'ঘিওর' },
      { name: 'Daulatpur', nameBn: 'দৌলতপুর' },
    ],
  },
  {
    name: 'Munshiganj',
    nameBn: 'মুন্সীগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    aliases: ['Munshigonj', 'Vikrampur'],
    thanas: [
      { name: 'Munshiganj Sadar', nameBn: 'মুন্সীগঞ্জ সদর', isCityArea: true },
      { name: 'Srinagar', nameBn: 'শ্রীনগর' },
      { name: 'Sirajdikhan', nameBn: 'সিরাজদিখান' },
      { name: 'Lohajang', nameBn: 'লৌহজং', aliases: ['Mawa'] },
      { name: 'Tongibari', nameBn: 'টঙ্গীবাড়ী' },
      { name: 'Gazaria', nameBn: 'গজারিয়া' },
    ],
  },
  {
    name: 'Faridpur',
    nameBn: 'ফরিদপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Faridpur Sadar', nameBn: 'ফরিদপুর সদর', isCityArea: true },
      { name: 'Boalmari', nameBn: 'বোয়ালমারী' },
      { name: 'Bhanga', nameBn: 'ভাঙ্গা' },
      { name: 'Madhukhali', nameBn: 'মধুখালী' },
      { name: 'Nagarkanda', nameBn: 'নগরকান্দা' },
      { name: 'Saltha', nameBn: 'সালথা' },
      { name: 'Sadarpur', nameBn: 'সদরপুর' },
      { name: 'Charbhadrasan', nameBn: 'চরভদ্রাসন' },
      { name: 'Alfadanga', nameBn: 'আলফাডাঙা' },
    ],
  },
  {
    name: 'Madaripur',
    nameBn: 'মাদারীপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Madaripur Sadar', nameBn: 'মাদারীপুর সদর', isCityArea: true },
      { name: 'Rajoir', nameBn: 'রাজৈর' },
      { name: 'Kalkini', nameBn: 'কালকিনি' },
      { name: 'Shibchar', nameBn: 'শিবচর' },
      { name: 'Dasar', nameBn: 'ডাসার' },
    ],
  },
  {
    name: 'Gopalganj',
    nameBn: 'গোপালগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Gopalganj Sadar', nameBn: 'গোপালগঞ্জ সদর', isCityArea: true },
      { name: 'Kotalipara', nameBn: 'কোটালীপাড়া' },
      { name: 'Tungipara', nameBn: 'টুঙ্গিপাড়া' },
      { name: 'Kashiani', nameBn: 'কাশিয়ানী' },
      { name: 'Muksudpur', nameBn: 'মুকসুদপুর' },
    ],
  },
  {
    name: 'Rajbari',
    nameBn: 'রাজবাড়ী',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Rajbari Sadar', nameBn: 'রাজবাড়ী সদর', isCityArea: true },
      { name: 'Pangsha', nameBn: 'পাংশা' },
      { name: 'Kalukhali', nameBn: 'কালুখালী' },
      { name: 'Baliakandi', nameBn: 'বালিয়াকান্দি' },
      { name: 'Goalanda', nameBn: 'গোয়ালন্দ', aliases: ['Daulatdia'] },
    ],
  },
  {
    name: 'Shariatpur',
    nameBn: 'শরীয়তপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    thanas: [
      { name: 'Shariatpur Sadar', nameBn: 'শরীয়তপুর সদর', isCityArea: true },
      { name: 'Naria', nameBn: 'নড়িয়া' },
      { name: 'Zajira', nameBn: 'জাজিরা' },
      { name: 'Gosairhat', nameBn: 'গোসাইরহাট' },
      { name: 'Bhedarganj', nameBn: 'ভেদরগঞ্জ' },
      { name: 'Damudya', nameBn: 'ডামুড্যা' },
    ],
  },

  // -------------------------------------------------------------
  // 2. CHATTOGRAM DIVISION (১১টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Chittagong',
    nameBn: 'চট্টগ্রাম',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    aliases: ['Chattogram', 'Chattogram City', 'Ctg', 'চট্টগ্রাম সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Kotwali', nameBn: 'কোতোয়ালী', isCityArea: true },
      { name: 'Panchlaish', nameBn: 'পাঁচলাইশ', aliases: ['GEC', 'Nasirabad'], isCityArea: true },
      { name: 'Agrabad / Double Mooring', nameBn: 'আগ্রাবাদ / ডবল মুরিং', aliases: ['Agrabad', 'Double Mooring'], isCityArea: true },
      { name: 'Halishahar', nameBn: 'হালিশহর', isCityArea: true },
      { name: 'Nasirabad / Khulshi', nameBn: 'নাসিরাবাদ / খুলশী', aliases: ['Khulshi'], isCityArea: true },
      { name: 'Pahartali', nameBn: 'পাহাড়তলী', isCityArea: true },
      { name: 'Akbar Shah', nameBn: 'আকবর শাহ', isCityArea: true },
      { name: 'Bakalia', nameBn: 'বাকলিয়া', isCityArea: true },
      { name: 'Chandgaon', nameBn: 'চাঁন্দগাঁও', aliases: ['Bahaddarhat'], isCityArea: true },
      { name: 'Patenga', nameBn: 'পতেঙ্গা', isCityArea: true },
      { name: 'Bayezid', nameBn: 'বায়েজিদ বোস্তামী', aliases: ['Oxygen'], isCityArea: true },
      { name: 'Chawkbazar', nameBn: 'চকবাজার', isCityArea: true },
      { name: 'Sadarghat', nameBn: 'সদরঘাট', isCityArea: true },
      { name: 'Bandar', nameBn: 'বন্দর', isCityArea: true },
      { name: 'EPZ', nameBn: 'ইপিজেড', isCityArea: true },
      { name: 'Karnaphuli', nameBn: 'কর্ণফুলী', isCityArea: true },
      { name: 'Sitakunda', nameBn: 'সীতাকুণ্ড' },
      { name: 'Hathazari', nameBn: 'হাটহাজারী' },
      { name: 'Mirsharai', nameBn: 'মীরসরাই' },
      { name: 'Patiya', nameBn: 'পটিয়া' },
      { name: 'Boalkhali', nameBn: 'বোয়ালখালী' },
      { name: 'Anwara', nameBn: 'আনোয়ারা' },
      { name: 'Raozan', nameBn: 'রাউজান' },
      { name: 'Rangunia', nameBn: 'রাঙ্গুনিয়া' },
      { name: 'Chandanaish', nameBn: 'চন্দনাইশ' },
      { name: 'Banshkhali', nameBn: 'বাঁশখালী' },
      { name: 'Satkania', nameBn: 'সাতকানিয়া' },
      { name: 'Lohagara', nameBn: 'লোহাগাড়া' },
      { name: 'Fatikchhari', nameBn: 'ফটিকছড়ি' },
      { name: 'Sandwip', nameBn: 'সন্দ্বীপ' },
    ],
  },
  {
    name: "Cox's Bazar",
    nameBn: 'কক্সবাজার',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    aliases: ['Coxs Bazar', 'Coxsbazar'],
    thanas: [
      { name: "Cox's Bazar Sadar", nameBn: 'কক্সবাজার সদর', isCityArea: true },
      { name: 'Ramu', nameBn: 'রামু' },
      { name: 'Chakaria', nameBn: 'চকরিয়া' },
      { name: 'Pekua', nameBn: 'পেকুয়া' },
      { name: 'Ukhia', nameBn: 'উখিয়া' },
      { name: 'Teknaf', nameBn: 'টেকনাফ' },
      { name: 'Kutubdia', nameBn: 'কুতুবদিয়া' },
      { name: 'Moheshkhali', nameBn: 'মহেশখালী' },
      { name: 'Eidgaon', nameBn: 'ঈদগাঁও' },
    ],
  },
  {
    name: 'Comilla',
    nameBn: 'কুমিল্লা',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    aliases: ['Cumilla', 'Cumilla City', 'কুমিল্লা সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Kotwali', nameBn: 'কোতোয়ালী / আদর্শ সদর', aliases: ['Adarsha Sadar', 'Comilla Sadar', 'Cumilla Sadar', 'Kandirpar'], isCityArea: true },
      { name: 'Sadar South', nameBn: 'সদর দক্ষিণ', isCityArea: true },
      { name: 'Laksam', nameBn: 'লাকসাম' },
      { name: 'Debidwar', nameBn: 'দেবিদ্বার' },
      { name: 'Daudkandi', nameBn: 'দাউদকান্দি' },
      { name: 'Chandina', nameBn: 'চান্দিনা' },
      { name: 'Muradnagar', nameBn: 'মুরাদনগর' },
      { name: 'Chauddagram', nameBn: 'চৌদ্দগ্রাম' },
      { name: 'Barura', nameBn: 'বরুড়া' },
      { name: 'Burichang', nameBn: 'বুড়িচং' },
      { name: 'Brahmanpara', nameBn: 'ব্রাহ্মণপাড়া' },
      { name: 'Homna', nameBn: 'হোমনা' },
      { name: 'Meghna', nameBn: 'মেঘনা' },
      { name: 'Titas', nameBn: 'তিতাস' },
      { name: 'Monohorganj', nameBn: 'মনোহরগঞ্জ' },
      { name: 'Nangalkot', nameBn: 'নাঙ্গলকোট' },
      { name: 'Lalmai', nameBn: 'লালমাই' },
    ],
  },
  {
    name: 'Feni',
    nameBn: 'ফেনী',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    thanas: [
      { name: 'Feni Sadar', nameBn: 'ফেনী সদর', isCityArea: true },
      { name: 'Daganbhuiyan', nameBn: 'দাগনভূঁঞা' },
      { name: 'Sonagazi', nameBn: 'সোনাগাজী' },
      { name: 'Chhagalnaiya', nameBn: 'ছাগলনাইয়া' },
      { name: 'Parshuram', nameBn: 'পরশুরাম' },
      { name: 'Fulgazi', nameBn: 'ফুলগাজী' },
    ],
  },
  {
    name: 'Noakhali',
    nameBn: 'নোয়াখালী',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    thanas: [
      { name: 'Sudharam / Sadar', nameBn: 'সুধারাম / নোয়াখালী সদর', aliases: ['Maijdee', 'মাইজদী', 'Noakhali Sadar'], isCityArea: true },
      { name: 'Begumganj', nameBn: 'বেগমগঞ্জ', aliases: ['Chowmuhani', 'চৌমুহনী'] },
      { name: 'Chatkhil', nameBn: 'চাটখিল' },
      { name: 'Senbagh', nameBn: 'সেনবাগ' },
      { name: 'Companiganj', nameBn: 'কোম্পানীগঞ্জ', aliases: ['Basurhat'] },
      { name: 'Hatiya', nameBn: 'হাতিয়া' },
      { name: 'Kabirhat', nameBn: 'কবিরহাট' },
      { name: 'Subarnachar', nameBn: 'সুবর্ণচর' },
      { name: 'Sonaimuri', nameBn: 'সোনাইমুড়ী' },
    ],
  },
  {
    name: 'Lakshmipur',
    nameBn: 'লক্ষ্মীপুর',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    aliases: ['Laxmipur'],
    thanas: [
      { name: 'Lakshmipur Sadar', nameBn: 'লক্ষ্মীপুর সদর', isCityArea: true },
      { name: 'Raipur', nameBn: 'রায়পুর' },
      { name: 'Ramganj', nameBn: 'রামগঞ্জ' },
      { name: 'Ramgati', nameBn: 'রামগতি' },
      { name: 'Kamalnagar', nameBn: 'কমলনগর' },
    ],
  },
  {
    name: 'Brahmanbaria',
    nameBn: 'ব্রাহ্মণবাড়িয়া',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    aliases: ['B. Baria', 'B-Baria'],
    thanas: [
      { name: 'Brahmanbaria Sadar', nameBn: 'ব্রাহ্মণবাড়িয়া সদর', isCityArea: true },
      { name: 'Ashuganj', nameBn: 'আশুগঞ্জ' },
      { name: 'Sarail', nameBn: 'সরাইল' },
      { name: 'Kasba', nameBn: 'কসবা' },
      { name: 'Nabinagar', nameBn: 'নবীনগর' },
      { name: 'Akhaura', nameBn: 'আখাউড়া' },
      { name: 'Bancharampur', nameBn: 'বাঞ্ছারামপুর' },
      { name: 'Bijoynagar', nameBn: 'বিজয়নগর' },
      { name: 'Nasirnagar', nameBn: 'নাসিরনগর' },
    ],
  },
  {
    name: 'Chandpur',
    nameBn: 'চাঁদপুর',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    thanas: [
      { name: 'Chandpur Sadar', nameBn: 'চাঁদপুর সদর', isCityArea: true },
      { name: 'Hajiganj', nameBn: 'হাজীগঞ্জ' },
      { name: 'Faridganj', nameBn: 'ফরিদগঞ্জ' },
      { name: 'Matlab North', nameBn: 'মতলব উত্তর' },
      { name: 'Matlab South', nameBn: 'মতলব দক্ষিণ' },
      { name: 'Shahrasti', nameBn: 'শাহরাস্তি' },
      { name: 'Kachua', nameBn: 'কচুয়া' },
      { name: 'Haimchar', nameBn: 'হাইমচর' },
    ],
  },
  {
    name: 'Khagrachhari',
    nameBn: 'খাগড়াছড়ি',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    aliases: ['Khagrachori'],
    thanas: [
      { name: 'Khagrachhari Sadar', nameBn: 'খাগড়াছড়ি সদর', isCityArea: true },
      { name: 'Dighinala', nameBn: 'দিঘীনালা' },
      { name: 'Panchhari', nameBn: 'পানছড়ি' },
      { name: 'Mahalchhari', nameBn: 'মহালছড়ি' },
      { name: 'Matiranga', nameBn: 'মাটিরাঙ্গা' },
      { name: 'Guimara', nameBn: 'গুইমারা' },
      { name: 'Ramgarh', nameBn: 'রামগড়' },
      { name: 'Manikchhari', nameBn: 'মানিকছড়ি' },
      { name: 'Laxmichhari', nameBn: 'লক্ষ্মীছড়ি' },
    ],
  },
  {
    name: 'Rangamati',
    nameBn: 'রাঙ্গামাটি',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    thanas: [
      { name: 'Rangamati Sadar', nameBn: 'রাঙ্গামাটি সদর', isCityArea: true },
      { name: 'Kaptai', nameBn: 'কাপ্তাই' },
      { name: 'Kawkhali', nameBn: 'কাউখালী' },
      { name: 'Baghaichhari', nameBn: 'বাঘাইছড়ি' },
      { name: 'Barkal', nameBn: 'বরকল' },
      { name: 'Langadu', nameBn: 'লংগদু' },
      { name: 'Rajasthali', nameBn: 'রাজস্থলী' },
      { name: 'Belaichhari', nameBn: 'বিলাইছড়ি' },
      { name: 'Juraichhari', nameBn: 'জুরাইছড়ি' },
      { name: 'Naniarchar', nameBn: 'নানিয়ারচর' },
    ],
  },
  {
    name: 'Bandarban',
    nameBn: 'বান্দরবান',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    thanas: [
      { name: 'Bandarban Sadar', nameBn: 'বান্দরবান সদর', isCityArea: true },
      { name: 'Thanchi', nameBn: 'থানচি' },
      { name: 'Ruma', nameBn: 'রুমা' },
      { name: 'Rowangchhari', nameBn: 'রোয়াংছড়ি' },
      { name: 'Lama', nameBn: 'লামা' },
      { name: 'Alikadam', nameBn: 'আলীকদম' },
      { name: 'Naikhongchhari', nameBn: 'নাইক্ষ্যংছড়ি' },
    ],
  },

  // -------------------------------------------------------------
  // 3. RAJSHAHI DIVISION (৮টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Rajshahi',
    nameBn: 'রাজশাহী',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    aliases: ['Rajshahi City', 'রাজশাহী সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Boalia', nameBn: 'বোয়ালিয়া', aliases: ['Shaheb Bazar'], isCityArea: true },
      { name: 'Motihar', nameBn: 'মতিহার', isCityArea: true },
      { name: 'Rajpara', nameBn: 'রাজপাড়া', isCityArea: true },
      { name: 'Shah Makhdum', nameBn: 'শাহ মখদুম', isCityArea: true },
      { name: 'Chandrima', nameBn: 'চন্দ্রিমা', isCityArea: true },
      { name: 'Katakhali', nameBn: 'কাটাখালী', isCityArea: true },
      { name: 'Kashiadanga', nameBn: 'কাশিয়াডাঙ্গা', isCityArea: true },
      { name: 'Belpukur', nameBn: 'বেলপুকুর', isCityArea: true },
      { name: 'Damkura', nameBn: 'দামকুড়া', isCityArea: true },
      { name: 'Kornohar', nameBn: 'কর্ণহার', isCityArea: true },
      { name: 'Paba', nameBn: 'পবা' },
      { name: 'Durgapur', nameBn: 'দুর্গাপুর' },
      { name: 'Bagha', nameBn: 'বাঘা' },
      { name: 'Charghat', nameBn: 'চারঘাট' },
      { name: 'Puthia', nameBn: 'পুঠিয়া' },
      { name: 'Godagari', nameBn: 'গোদাগাড়ী' },
      { name: 'Tanore', nameBn: 'তানোর' },
      { name: 'Mohanpur', nameBn: 'মোহনপুর' },
      { name: 'Bagmara', nameBn: 'বাগমারা' },
    ],
  },
  {
    name: 'Bogra',
    nameBn: 'বগুড়া',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    aliases: ['Bogura', 'Bogura Sadar'],
    thanas: [
      { name: 'Bogra Sadar', nameBn: 'বগুড়া সদর', aliases: ['Bogura Sadar', 'Satmatha'], isCityArea: true },
      { name: 'Shajahanpur', nameBn: 'শাজাহানপুর' },
      { name: 'Shibganj', nameBn: 'শিবগঞ্জ' },
      { name: 'Sherpur', nameBn: 'শেরপুর' },
      { name: 'Gabtali', nameBn: 'গাবতলী' },
      { name: 'Kahaloo', nameBn: 'কাহালু' },
      { name: 'Dupchanchia', nameBn: 'দুপচাঁচিয়া' },
      { name: 'Adamdighi', nameBn: 'আদমদীঘি' },
      { name: 'Nandigram', nameBn: 'নন্দীগ্রাম' },
      { name: 'Sonatola', nameBn: 'সোনাতলা' },
      { name: 'Sariakandi', nameBn: 'সারিয়াকান্দি' },
      { name: 'Dhunat', nameBn: 'ধুনট' },
    ],
  },
  {
    name: 'Pabna',
    nameBn: 'পাবনা',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    thanas: [
      { name: 'Pabna Sadar', nameBn: 'পাবনা সদর', isCityArea: true },
      { name: 'Ishwardi', nameBn: 'ঈশ্বরদী' },
      { name: 'Santhia', nameBn: 'সাঁথিয়া' },
      { name: 'Chatmohar', nameBn: 'চাটমোহর' },
      { name: 'Bhangoora', nameBn: 'ভাঙ্গুড়া' },
      { name: 'Faridpur', nameBn: 'ফরিদপুর' },
      { name: 'Bera', nameBn: 'বেড়া' },
      { name: 'Sujanagar', nameBn: 'সুজানগর' },
      { name: 'Atgharia', nameBn: 'আটঘরিয়া' },
    ],
  },
  {
    name: 'Sirajganj',
    nameBn: 'সিরাজগঞ্জ',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    thanas: [
      { name: 'Sirajganj Sadar', nameBn: 'সিরাজগঞ্জ সদর', isCityArea: true },
      { name: 'Shahjadpur', nameBn: 'শাহজাদপুর' },
      { name: 'Ullapara', nameBn: 'উল্লাপাড়া' },
      { name: 'Belkuchi', nameBn: 'বেলকুচি' },
      { name: 'Kazipur', nameBn: 'কাজীপুর' },
      { name: 'Kamarkhanda', nameBn: 'কামারখন্দ' },
      { name: 'Chauhali', nameBn: 'চৌহালী' },
      { name: 'Tarash', nameBn: 'তাড়াশ' },
      { name: 'Raiganj', nameBn: 'রায়গঞ্জ' },
    ],
  },
  {
    name: 'Naogaon',
    nameBn: 'নওগাঁ',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    thanas: [
      { name: 'Naogaon Sadar', nameBn: 'নওগাঁ সদর', isCityArea: true },
      { name: 'Raninagar', nameBn: 'রাণীনগর' },
      { name: 'Atrai', nameBn: 'আত্রাই' },
      { name: 'Manda', nameBn: 'মান্দা' },
      { name: 'Mahadevpur', nameBn: 'মহাদেবপুর' },
      { name: 'Dhamoirhat', nameBn: 'ধামইরহাট' },
      { name: 'Patnitala', nameBn: 'পত্নীতলা' },
      { name: 'Badalgachhi', nameBn: 'বদলগাছী' },
      { name: 'Niamatpur', nameBn: 'নিয়ামতপুর' },
      { name: 'Sapahar', nameBn: 'সাপাহার' },
      { name: 'Porsha', nameBn: 'পোরশা' },
    ],
  },
  {
    name: 'Natore',
    nameBn: 'নাটোর',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    thanas: [
      { name: 'Natore Sadar', nameBn: 'নাটোর সদর', isCityArea: true },
      { name: 'Singra', nameBn: 'সিংড়া' },
      { name: 'Baraigram', nameBn: 'বড়াইগ্রাম' },
      { name: 'Gurudaspur', nameBn: 'গুরুদাসপুর' },
      { name: 'Lalpur', nameBn: 'লালপুর' },
      { name: 'Bagatipara', nameBn: 'বাগাতিপাড়া' },
      { name: 'Naldanga', nameBn: 'নলডাঙ্গা' },
    ],
  },
  {
    name: 'Chapainawabganj',
    nameBn: 'চাঁপাইনবাবগঞ্জ',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    aliases: ['Nawabganj', 'Chapai Nawabganj'],
    thanas: [
      { name: 'Chapainawabganj Sadar', nameBn: 'চাঁপাইনবাবগঞ্জ সদর', isCityArea: true },
      { name: 'Shibganj', nameBn: 'শিবগঞ্জ' },
      { name: 'Gomastapur', nameBn: 'গোমস্তাপুর' },
      { name: 'Nachole', nameBn: 'নাচোল' },
      { name: 'Bholahat', nameBn: 'ভোলাহাট' },
    ],
  },
  {
    name: 'Joypurhat',
    nameBn: 'জয়পুরহাট',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    thanas: [
      { name: 'Joypurhat Sadar', nameBn: 'জয়পুরহাট সদর', isCityArea: true },
      { name: 'Panchbibi', nameBn: 'পাঁচবিবি' },
      { name: 'Akkelpur', nameBn: 'আক্কেলপুর' },
      { name: 'Khetlal', nameBn: 'খেতলাল' },
      { name: 'Kalai', nameBn: 'কালাই' },
    ],
  },

  // -------------------------------------------------------------
  // 4. KHULNA DIVISION (১০টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Khulna',
    nameBn: 'খুলনা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    aliases: ['Khulna City', 'খুলনা সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Khulna Sadar', nameBn: 'খুলনা সদর', isCityArea: true },
      { name: 'Sonadanga', nameBn: 'সোনাডাঙ্গা', isCityArea: true },
      { name: 'Khalishpur', nameBn: 'খালিশপুর', isCityArea: true },
      { name: 'Daulatpur', nameBn: 'দৌলতপুর', isCityArea: true },
      { name: 'Khan Jahan Ali', nameBn: 'খান জাহান আলী', isCityArea: true },
      { name: 'Aranghata', nameBn: 'আড়ংঘাটা', isCityArea: true },
      { name: 'Harintana', nameBn: 'হরিণটানা', isCityArea: true },
      { name: 'Labanchara', nameBn: 'লবণচরা', isCityArea: true },
      { name: 'Dumuria', nameBn: 'ডুমুরিয়া' },
      { name: 'Rupsha', nameBn: 'রূপসা' },
      { name: 'Phultala', nameBn: 'ফুলতলা' },
      { name: 'Dighalia', nameBn: 'দিঘলিয়া' },
      { name: 'Paikgachha', nameBn: 'পাইকগাছা' },
      { name: 'Batiaghata', nameBn: 'বটিয়াঘাটা' },
      { name: 'Dacope', nameBn: 'দাকোপ' },
      { name: 'Terokhada', nameBn: 'তেরখাদা' },
      { name: 'Koyra', nameBn: 'কয়রা' },
    ],
  },
  {
    name: 'Jessore',
    nameBn: 'যশোর',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    aliases: ['Jashore'],
    thanas: [
      { name: 'Kotwali', nameBn: 'কোতোয়ালী / যশোর সদর', aliases: ['Jessore Sadar', 'Jashore Sadar'], isCityArea: true },
      { name: 'Jhikargachha', nameBn: 'ঝিকরগাছা' },
      { name: 'Sharsha', nameBn: 'শার্শা', aliases: ['Benapole', 'বেনাপোল'] },
      { name: 'Manirampur', nameBn: 'মণিরামপুর' },
      { name: 'Keshabpur', nameBn: 'কেশবপুর' },
      { name: 'Abhaynagar', nameBn: 'অভয়নগর', aliases: ['Noapara'] },
      { name: 'Bagherpara', nameBn: 'বাঘারপাড়া' },
      { name: 'Chaugachha', nameBn: 'চৌগাছা' },
    ],
  },
  {
    name: 'Kushtia',
    nameBn: 'কুষ্টিয়া',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    thanas: [
      { name: 'Kushtia Sadar', nameBn: 'কুষ্টিয়া সদর', isCityArea: true },
      { name: 'Kumarkhali', nameBn: 'কুমারখালী' },
      { name: 'Bheramara', nameBn: 'ভেড়ামারা' },
      { name: 'Mirpur', nameBn: 'মিরপুর' },
      { name: 'Daulatpur', nameBn: 'দৌলতপুর' },
      { name: 'Khoksa', nameBn: 'খোকসা' },
    ],
  },
  {
    name: 'Satkhira',
    nameBn: 'সাতক্ষীরা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    thanas: [
      { name: 'Satkhira Sadar', nameBn: 'সাতক্ষীরা সদর', isCityArea: true },
      { name: 'Kalaroa', nameBn: 'কলারোয়া' },
      { name: 'Tala', nameBn: 'তালা' },
      { name: 'Kaliganj', nameBn: 'কালীগঞ্জ' },
      { name: 'Shyamnagar', nameBn: 'শ্যামনগর' },
      { name: 'Assasuni', nameBn: 'আশাশুনি' },
      { name: 'Debhata', nameBn: 'দেবহাটা' },
    ],
  },
  {
    name: 'Bagerhat',
    nameBn: 'বাগেরহাট',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    thanas: [
      { name: 'Bagerhat Sadar', nameBn: 'বাগেরহাট সদর', isCityArea: true },
      { name: 'Mongla', nameBn: 'মোংলা' },
      { name: 'Fakirhat', nameBn: 'ফকিরহাট' },
      { name: 'Rampal', nameBn: 'রামপাল' },
      { name: 'Mollahat', nameBn: 'মোল্লাহাট' },
      { name: 'Kachua', nameBn: 'কচুয়া' },
      { name: 'Chitalmari', nameBn: 'চিতলমারী' },
      { name: 'Morrelganj', nameBn: 'মোড়েলগঞ্জ' },
      { name: 'Sarankhola', nameBn: 'শরণখোলা' },
    ],
  },
  {
    name: 'Jhenaidah',
    nameBn: 'ঝিনাইদহ',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    aliases: ['Jhenidah'],
    thanas: [
      { name: 'Jhenaidah Sadar', nameBn: 'ঝিনাইদহ সদর', isCityArea: true },
      { name: 'Kaliganj', nameBn: 'কালীগঞ্জ' },
      { name: 'Kotchandpur', nameBn: 'কোটচাঁদপুর' },
      { name: 'Maheshpur', nameBn: 'মহেশপুর' },
      { name: 'Shailkupa', nameBn: 'শৈলকুপা' },
      { name: 'Harinakunda', nameBn: 'হরিণাকুণ্ডু' },
    ],
  },
  {
    name: 'Chuadanga',
    nameBn: 'চুয়াডাঙ্গা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    thanas: [
      { name: 'Chuadanga Sadar', nameBn: 'চুয়াডাঙ্গা সদর', isCityArea: true },
      { name: 'Alamdanga', nameBn: 'আলমডাঙ্গা' },
      { name: 'Damurhuda', nameBn: 'দামুড়হুদা' },
      { name: 'Jibannagar', nameBn: 'জীবননগর' },
    ],
  },
  {
    name: 'Meherpur',
    nameBn: 'মেহেরপুর',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    thanas: [
      { name: 'Meherpur Sadar', nameBn: 'মেহেরপুর সদর', isCityArea: true },
      { name: 'Gangni', nameBn: 'গাংনী' },
      { name: 'Mujibnagar', nameBn: 'মুজিবনগর' },
    ],
  },
  {
    name: 'Narail',
    nameBn: 'নড়াইল',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    thanas: [
      { name: 'Narail Sadar', nameBn: 'নড়াইল সদর', isCityArea: true },
      { name: 'Kalia', nameBn: 'কালিয়া' },
      { name: 'Lohagara', nameBn: 'লোহাগড়া' },
    ],
  },
  {
    name: 'Magura',
    nameBn: 'মাগুরা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    thanas: [
      { name: 'Magura Sadar', nameBn: 'মাগুরা সদর', isCityArea: true },
      { name: 'Sreepur', nameBn: 'শ্রীপুর' },
      { name: 'Mohammadpur', nameBn: 'মোহাম্মদপুর' },
      { name: 'Shalika', nameBn: 'শালিখা' },
    ],
  },

  // -------------------------------------------------------------
  // 5. SYLHET DIVISION (৪টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Sylhet',
    nameBn: 'সিলেট',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    aliases: ['Sylhet City', 'সিলেট সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Sylhet Sadar / Kotwali', nameBn: 'সিলেট সদর / কোতোয়ালী', aliases: ['Kotwali', 'Sylhet Sadar'], isCityArea: true },
      { name: 'Amberkhana / Zindabazar', nameBn: 'আম্বরখানা / জিন্দাবাজার', aliases: ['Amberkhana', 'Zindabazar'], isCityArea: true },
      { name: 'Shahjalal Uposhohor', nameBn: 'শাহজালাল উপশহর', aliases: ['Uposhohor'], isCityArea: true },
      { name: 'Jalalabad', nameBn: 'জালালাবাদ', isCityArea: true },
      { name: 'Shahporan', nameBn: 'শাহপরাণ', isCityArea: true },
      { name: 'Airport', nameBn: 'বিমানবন্দর', isCityArea: true },
      { name: 'Moglabazar', nameBn: 'মোগলাবাজার', isCityArea: true },
      { name: 'South Surma', nameBn: 'দক্ষিণ সুরমা', isCityArea: true },
      { name: 'Osmani Nagar', nameBn: 'ওসমানীনগর', aliases: ['Osmaninagar'] },
      { name: 'Beanibazar', nameBn: 'বিয়ানীবাজার' },
      { name: 'Golapganj', nameBn: 'গোলাপগঞ্জ' },
      { name: 'Balaganj', nameBn: 'বালাগঞ্জ' },
      { name: 'Biswanath', nameBn: 'বিশ্বনাথ' },
      { name: 'Fenchuganj', nameBn: 'ফেঞ্চুগঞ্জ' },
      { name: 'Zakiganj', nameBn: 'জকিগঞ্জ' },
      { name: 'Gowainghat', nameBn: 'গোয়াইনঘাট' },
      { name: 'Jaintiapur', nameBn: 'জৈন্তাপুর' },
      { name: 'Kanaighat', nameBn: 'কানাইঘাট' },
      { name: 'Companiganj', nameBn: 'কোম্পানীগঞ্জ' },
    ],
  },
  {
    name: 'Moulvibazar',
    nameBn: 'মৌলভীবাজার',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    aliases: ['Maulvibazar'],
    thanas: [
      { name: 'Moulvibazar Sadar', nameBn: 'মৌলভীবাজার সদর', isCityArea: true },
      { name: 'Sreemangal', nameBn: 'শ্রীমঙ্গল' },
      { name: 'Kamalganj', nameBn: 'কমলগঞ্জ' },
      { name: 'Kulaura', nameBn: 'কুলাউড়া' },
      { name: 'Barlekha', nameBn: 'বড়লেখা' },
      { name: 'Juri', nameBn: 'জুড়ী' },
      { name: 'Rajnagar', nameBn: 'রাজনগর' },
    ],
  },
  {
    name: 'Habiganj',
    nameBn: 'হবিগঞ্জ',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    thanas: [
      { name: 'Habiganj Sadar', nameBn: 'হবিগঞ্জ সদর', isCityArea: true },
      { name: 'Shayestaganj', nameBn: 'শায়েস্তাগঞ্জ' },
      { name: 'Nabiganj', nameBn: 'নবীগঞ্জ' },
      { name: 'Bahubal', nameBn: 'বাহুবল' },
      { name: 'Madhabpur', nameBn: 'মাধবপুর' },
      { name: 'Chunarughat', nameBn: 'চুনারুঘাট' },
      { name: 'Lakhai', nameBn: 'লাখাই' },
      { name: 'Ajmiriganj', nameBn: 'আজমিরীগঞ্জ' },
      { name: 'Baniachong', nameBn: 'বানিয়াচং', aliases: ['Baniya Chong'] },
    ],
  },
  {
    name: 'Sunamganj',
    nameBn: 'সুনামগঞ্জ',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    thanas: [
      { name: 'Sunamganj Sadar', nameBn: 'সুনামগঞ্জ সদর', isCityArea: true },
      { name: 'Chhatak', nameBn: 'ছাতক' },
      { name: 'Jagannathpur', nameBn: 'জগন্নাথপুর' },
      { name: 'Derai', nameBn: 'দিরাই' },
      { name: 'Sullah', nameBn: 'শাল্লা' },
      { name: 'Bishwamambharpur', nameBn: 'বিশ্বম্ভরপুর' },
      { name: 'Tahirpur', nameBn: 'তাহিরপুর' },
      { name: 'Jamalganj', nameBn: 'জামালগঞ্জ' },
      { name: 'Doarabazar', nameBn: 'দোয়ারাবাজার' },
      { name: 'Dharmapasha', nameBn: 'ধর্মপাশা' },
      { name: 'Shantiganj', nameBn: 'শান্তিগঞ্জ', aliases: ['South Sunamganj'] },
      { name: 'Madhyanagar', nameBn: 'মধ্যনগর' },
    ],
  },

  // -------------------------------------------------------------
  // 6. BARISHAL DIVISION (৬টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Barisal',
    nameBn: 'বরিশাল',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    aliases: ['Barishal', 'Barishal City', 'বরিশাল সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Kotwali', nameBn: 'কোতোয়ালী / বরিশাল সদর', aliases: ['Barisal Sadar', 'Barishal Sadar'], isCityArea: true },
      { name: 'Airport', nameBn: 'এয়ারপোর্ট', isCityArea: true },
      { name: 'Kawnia', nameBn: 'কাউনিয়া', isCityArea: true },
      { name: 'Bandar', nameBn: 'বন্দর', isCityArea: true },
      { name: 'Babuganj', nameBn: 'বাবুগঞ্জ' },
      { name: 'Bakerganj', nameBn: 'বাকেরগঞ্জ' },
      { name: 'Gaurnadi', nameBn: 'গৌরনদী' },
      { name: 'Wazirpur', nameBn: 'উজিরপুর' },
      { name: 'Agailjhara', nameBn: 'আগৈলঝাড়া' },
      { name: 'Banaripara', nameBn: 'বানারীপাড়া' },
      { name: 'Muladi', nameBn: 'মুলাদী' },
      { name: 'Mehendiganj', nameBn: 'মেহেন্দিগঞ্জ' },
      { name: 'Hizla', nameBn: 'হিজলা' },
    ],
  },
  {
    name: 'Bhola',
    nameBn: 'ভোলা',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    thanas: [
      { name: 'Bhola Sadar', nameBn: 'ভোলা সদর', isCityArea: true },
      { name: 'Burhanuddin', nameBn: 'বোরহানউদ্দিন' },
      { name: 'Char Fasson', nameBn: 'চরফ্যাশন', aliases: ['Charfasson'] },
      { name: 'Daulatkhan', nameBn: 'দৌলতখান' },
      { name: 'Lalmohan', nameBn: 'লালমোহন' },
      { name: 'Tajumuddin', nameBn: 'তজুমদ্দিন' },
      { name: 'Manpura', nameBn: 'মনপুরা' },
    ],
  },
  {
    name: 'Patuakhali',
    nameBn: 'পটুয়াখালী',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    thanas: [
      { name: 'Patuakhali Sadar', nameBn: 'পটুয়াখালী সদর', isCityArea: true },
      { name: 'Galachipa', nameBn: 'গলাচিপা' },
      { name: 'Bauphal', nameBn: 'বাউফল' },
      { name: 'Dashmina', nameBn: 'দশমিনা' },
      { name: 'Kalapara', nameBn: 'কলাপাড়া', aliases: ['Kuakata', 'কুয়াকাটা'] },
      { name: 'Mirzaganj', nameBn: 'মির্জাগঞ্জ' },
      { name: 'Dumki', nameBn: 'ডুমকি' },
      { name: 'Rangabali', nameBn: 'রাঙ্গাবালী' },
    ],
  },
  {
    name: 'Pirojpur',
    nameBn: 'পিরোজপুর',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    thanas: [
      { name: 'Pirojpur Sadar', nameBn: 'পিরোজপুর সদর', isCityArea: true },
      { name: 'Bhandaria', nameBn: 'ভান্ডারিয়া' },
      { name: 'Mathbaria', nameBn: 'মঠবাড়িয়া' },
      { name: 'Nazirpur', nameBn: 'নাজিরপুর' },
      { name: 'Nesarabad (Swarupkati)', nameBn: 'নেছারাবাদ (স্বরূপকাঠী)' },
      { name: 'Kawkhali', nameBn: 'কাউখালী' },
      { name: 'Zianagar (Indurkani)', nameBn: 'ইন্দুরকানী (জিয়ানগর)' },
    ],
  },
  {
    name: 'Barguna',
    nameBn: 'বরগুনা',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    thanas: [
      { name: 'Barguna Sadar', nameBn: 'বরগুনা সদর', isCityArea: true },
      { name: 'Amtali', nameBn: 'আমতলী' },
      { name: 'Patharghata', nameBn: 'পাথরঘাটা' },
      { name: 'Betagi', nameBn: 'বেতাগী' },
      { name: 'Bamna', nameBn: 'বামনা' },
      { name: 'Taltali', nameBn: 'তালতলী' },
    ],
  },
  {
    name: 'Jhalokati',
    nameBn: 'ঝালকাঠি',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    aliases: ['Jhalakathi'],
    thanas: [
      { name: 'Jhalokati Sadar', nameBn: 'ঝালকাঠি সদর', isCityArea: true },
      { name: 'Rajapur', nameBn: 'রাজাপুর' },
      { name: 'Nalchhiti', nameBn: 'নলছিটি' },
      { name: 'Kathalia', nameBn: 'কাঠালিয়া' },
    ],
  },

  // -------------------------------------------------------------
  // 7. RANGPUR DIVISION (৮টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Rangpur',
    nameBn: 'রংপুর',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    aliases: ['Rangpur City', 'রংপুর সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Kotwali', nameBn: 'কোতোয়ালী / রংপুর সদর', aliases: ['Rangpur Sadar'], isCityArea: true },
      { name: 'Tajhat', nameBn: 'তাজহাট', isCityArea: true },
      { name: 'Mahiganj', nameBn: 'মাহিগঞ্জ', isCityArea: true },
      { name: 'Haragach', nameBn: 'হারাগাছ', isCityArea: true },
      { name: 'Parshuram', nameBn: 'পরশুরাম', isCityArea: true },
      { name: 'Hajirhat', nameBn: 'হাজীরহাট', isCityArea: true },
      { name: 'Badarganj', nameBn: 'বদরগঞ্জ' },
      { name: 'Mithapukur', nameBn: 'মিঠাপুকুর' },
      { name: 'Pirgachha', nameBn: 'পীরগাছা' },
      { name: 'Pirganj', nameBn: 'পীরগঞ্জ' },
      { name: 'Gangachhara', nameBn: 'গঙ্গাচড়া' },
      { name: 'Kaunia', nameBn: 'কাউনিয়া' },
    ],
  },
  {
    name: 'Dinajpur',
    nameBn: 'দিনাজপুর',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    thanas: [
      { name: 'Dinajpur Sadar', nameBn: 'দিনাজপুর সদর', isCityArea: true },
      { name: 'Birganj', nameBn: 'বীরগঞ্জ' },
      { name: 'Birampur', nameBn: 'বিরামপুর' },
      { name: 'Parbatipur', nameBn: 'পার্বতীপুর' },
      { name: 'Phulbari', nameBn: 'ফুলবাড়ী' },
      { name: 'Chirirbandar', nameBn: 'চিরিরবন্দর' },
      { name: 'Nawabganj', nameBn: 'নবাবগঞ্জ' },
      { name: 'Biral', nameBn: 'বিরল' },
      { name: 'Bochaganj', nameBn: 'বোচাগঞ্জ' },
      { name: 'Khansama', nameBn: 'খানসামা' },
      { name: 'Ghoraghat', nameBn: 'ঘোড়াঘাট' },
      { name: 'Hakimpur', nameBn: 'হাকিমপুর', aliases: ['Hili'] },
      { name: 'Kaharole', nameBn: 'কাহারোল' },
    ],
  },
  {
    name: 'Gaibandha',
    nameBn: 'গাইবান্ধা',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    thanas: [
      { name: 'Gaibandha Sadar', nameBn: 'গাইবান্ধা সদর', isCityArea: true },
      { name: 'Gobindaganj', nameBn: 'গোবিন্দগঞ্জ' },
      { name: 'Sundarganj', nameBn: 'সুন্দরগঞ্জ' },
      { name: 'Sadullapur', nameBn: 'সাদুল্লাপুর' },
      { name: 'Saghata', nameBn: 'সাঘাটা' },
      { name: 'Palashbari', nameBn: 'পলাশবাড়ী' },
      { name: 'Phulchhari', nameBn: 'ফুলছড়ি' },
    ],
  },
  {
    name: 'Kurigram',
    nameBn: 'কুড়িগ্রাম',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    thanas: [
      { name: 'Kurigram Sadar', nameBn: 'কুড়িগ্রাম সদর', isCityArea: true },
      { name: 'Nageshwari', nameBn: 'নাগেশ্বরী' },
      { name: 'Bhurungamari', nameBn: 'ভুরুঙ্গামারী' },
      { name: 'Phulbari', nameBn: 'ফুলবাড়ী' },
      { name: 'Ulipur', nameBn: 'উলিপুর' },
      { name: 'Chilmari', nameBn: 'চিলমারী' },
      { name: 'Rajarhat', nameBn: 'রাজারহাট' },
      { name: 'Raomari', nameBn: 'রৌমারী' },
      { name: 'Char Rajibpur', nameBn: 'চর রাজীবপুর' },
    ],
  },
  {
    name: 'Nilphamari',
    nameBn: 'নীলফামারী',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    thanas: [
      { name: 'Nilphamari Sadar', nameBn: 'নীলফামারী সদর', isCityArea: true },
      { name: 'Saidpur', nameBn: 'সৈয়দপুর', isCityArea: true },
      { name: 'Domar', nameBn: 'ডোমার' },
      { name: 'Dimla', nameBn: 'ডিমলা' },
      { name: 'Jaldhaka', nameBn: 'জলঢাকা' },
      { name: 'Kishoreganj', nameBn: 'কিশোরগঞ্জ' },
    ],
  },
  {
    name: 'Panchagarh',
    nameBn: 'পঞ্চগড়',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    thanas: [
      { name: 'Panchagarh Sadar', nameBn: 'পঞ্চগড় সদর', isCityArea: true },
      { name: 'Tetulia', nameBn: 'তেঁতুলিয়া' },
      { name: 'Boda', nameBn: 'বোদা' },
      { name: 'Atwari', nameBn: 'আটোয়ারী' },
      { name: 'Debiganj', nameBn: 'দেবীগঞ্জ' },
    ],
  },
  {
    name: 'Thakurgaon',
    nameBn: 'ঠাকুরগাঁও',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    thanas: [
      { name: 'Thakurgaon Sadar', nameBn: 'ঠাকুরগাঁও সদর', isCityArea: true },
      { name: 'Pirganj', nameBn: 'পীরগঞ্জ' },
      { name: 'Baliadangi', nameBn: 'বালিয়াডাঙী' },
      { name: 'Ranisankail', nameBn: 'রাণীশংকৈল' },
      { name: 'Haripur', nameBn: 'হরিপুর' },
    ],
  },
  {
    name: 'Lalmonirhat',
    nameBn: 'লালমনিরহাট',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    thanas: [
      { name: 'Lalmonirhat Sadar', nameBn: 'লালমনিরহাট সদর', isCityArea: true },
      { name: 'Kaliganj', nameBn: 'কালীগঞ্জ' },
      { name: 'Aditmari', nameBn: 'আদিতমারী' },
      { name: 'Hatibandha', nameBn: 'হাতীবান্ধা' },
      { name: 'Patgram', nameBn: 'পাটগ্রাম', aliases: ['Burimari'] },
    ],
  },

  // -------------------------------------------------------------
  // 8. MYMENSINGH DIVISION (৪টি জেলা)
  // -------------------------------------------------------------
  {
    name: 'Mymensingh',
    nameBn: 'ময়মনসিংহ',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    aliases: ['Mymensingh City', 'ময়মনসিংহ সিটি'],
    isCityCorporation: true,
    thanas: [
      { name: 'Kotwali', nameBn: 'কোতোয়ালী / ময়মনসিংহ সদর', aliases: ['Mymensingh Sadar'], isCityArea: true },
      { name: 'Muktagachha', nameBn: 'মুক্তাগাছা' },
      { name: 'Fulbaria', nameBn: 'ফুলবাড়ীয়া' },
      { name: 'Trishal', nameBn: 'ত্রিশাল' },
      { name: 'Bhaluka', nameBn: 'ভালুকা' },
      { name: 'Gafargaon', nameBn: 'গফরগাঁও' },
      { name: 'Gauripur', nameBn: 'গৌরীপুর' },
      { name: 'Nandail', nameBn: 'নান্দাইল' },
      { name: 'Ishwarganj', nameBn: 'ঈশ্বরগঞ্জ' },
      { name: 'Haluaghat', nameBn: 'হালুয়াঘাট' },
      { name: 'Dhobaura', nameBn: 'ধোবাউড়া' },
      { name: 'Phulpur', nameBn: 'ফুলপুর' },
      { name: 'Tarakanda', nameBn: 'তারাকান্দা' },
    ],
  },
  {
    name: 'Jamalpur',
    nameBn: 'জামালপুর',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    thanas: [
      { name: 'Jamalpur Sadar', nameBn: 'জামালপুর সদর', isCityArea: true },
      { name: 'Sarishabari', nameBn: 'সরিষাবাড়ী' },
      { name: 'Melandaha', nameBn: 'মেলান্দহ' },
      { name: 'Islampur', nameBn: 'ইসলামপুর' },
      { name: 'Dewanganj', nameBn: 'দেওয়ানগঞ্জ' },
      { name: 'Madarganj', nameBn: 'মাদারগঞ্জ' },
      { name: 'Baksiganj', nameBn: 'বকশীগঞ্জ' },
    ],
  },
  {
    name: 'Netrokona',
    nameBn: 'নেত্রকোনা',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    aliases: ['Netrakona'],
    thanas: [
      { name: 'Netrokona Sadar', nameBn: 'নেত্রকোনা সদর', isCityArea: true },
      { name: 'Mohanganj', nameBn: 'মোহনগঞ্জ' },
      { name: 'Kendua', nameBn: 'কেন্দুয়া' },
      { name: 'Durgapur', nameBn: 'দুর্গাপুর' },
      { name: 'Kalmakanda', nameBn: 'কলমাকান্দা' },
      { name: 'Purbadhala', nameBn: 'পূর্বধলা' },
      { name: 'Atpara', nameBn: 'আটপাড়া' },
      { name: 'Madan', nameBn: 'মদন' },
      { name: 'Barhatta', nameBn: 'বারহাট্টা' },
      { name: 'Khaliajuri', nameBn: 'খালিয়াজুরী' },
    ],
  },
  {
    name: 'Sherpur',
    nameBn: 'শেরপুর',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    thanas: [
      { name: 'Sherpur Sadar', nameBn: 'শেরপুর সদর', isCityArea: true },
      { name: 'Nakla', nameBn: 'নকলা' },
      { name: 'Nalitabari', nameBn: 'নালিতাবাড়ী' },
      { name: 'Jhenaigati', nameBn: 'ঝিনাইগাতী' },
      { name: 'Sreebardi', nameBn: 'শ্রীবরদী' },
    ],
  },
];

/**
 * Returns all 8 Divisions of Bangladesh
 */
export function getAllDivisions(): DivisionGeo[] {
  return BANGLADESH_DIVISIONS;
}

/**
 * Returns all 64 Districts of Bangladesh
 */
export function getAllDistricts(): DistrictGeo[] {
  return BANGLADESH_DISTRICTS;
}

/**
 * Finds a district by canonical English name, Bengali name, or alternate spelling alias
 */
export function findDistrictByName(query: string): DistrictGeo | undefined {
  if (!query) return undefined;
  const norm = query.trim().toLowerCase();
  return BANGLADESH_DISTRICTS.find(
    (d) =>
      d.name.toLowerCase() === norm ||
      d.nameBn.toLowerCase() === norm ||
      d.aliases?.some((a) => a.toLowerCase() === norm)
  );
}

/**
 * Normalizes any district spelling/alias to its canonical stored name
 */
export function normalizeDistrictName(rawName: string): string {
  const found = findDistrictByName(rawName);
  return found ? found.name : rawName.trim();
}

/**
 * Returns the division object for a given district name/alias
 */
export function getDivisionForDistrict(districtName: string): DivisionGeo | undefined {
  const found = findDistrictByName(districtName);
  if (!found) return undefined;
  return BANGLADESH_DIVISIONS.find((div) => div.name === found.division);
}

/**
 * Returns districts filtered by division (accepts English or Bengali division name)
 */
export function getDistrictsByDivision(divisionName?: string): DistrictGeo[] {
  if (!divisionName || divisionName === 'all') return BANGLADESH_DISTRICTS;
  const norm = divisionName.trim().toLowerCase();
  return BANGLADESH_DISTRICTS.filter(
    (d) =>
      d.division.toLowerCase() === norm ||
      d.divisionBn.toLowerCase() === norm ||
      (norm === 'chittagong' && d.division === 'Chattogram') ||
      (norm === 'barisal' && d.division === 'Barishal')
  );
}

/**
 * Searches districts across English, Bengali, aliases, and division labels
 */
export function searchDistricts(query: string, divisionFilter?: string): DistrictGeo[] {
  const base = getDistrictsByDivision(divisionFilter);
  const q = query.trim().toLowerCase();
  if (!q) return base;
  return base.filter(
    (d) =>
      d.name.toLowerCase().includes(q) ||
      d.nameBn.toLowerCase().includes(q) ||
      d.division.toLowerCase().includes(q) ||
      d.divisionBn.toLowerCase().includes(q) ||
      d.aliases?.some((a) => a.toLowerCase().includes(q))
  );
}

/**
 * Helper to get all Thanas/Upazilas/City areas for a given district name
 * (Supports English name, Bengali name, and modern aliases like Chattogram/Cumilla/Bogura/Jashore/Barishal)
 */
export function getThanasForDistrict(districtName: string): ThanaGeo[] {
  const found = findDistrictByName(districtName);
  return found ? found.thanas : [];
}

/**
 * Searches thanas/upazilas/city areas inside a district
 */
export function searchThanasForDistrict(districtName: string, query: string): ThanaGeo[] {
  const thanas = getThanasForDistrict(districtName);
  const q = query.trim().toLowerCase();
  if (!q) return thanas;
  return thanas.filter(
    (t) =>
      t.name.toLowerCase().includes(q) ||
      t.nameBn.toLowerCase().includes(q) ||
      t.aliases?.some((a) => a.toLowerCase().includes(q))
  );
}

/**
 * Returns districts grouped by division in official order
 */
export function getGroupedDistrictsByDivision(): Array<{
  division: DivisionGeo;
  districts: DistrictGeo[];
}> {
  return BANGLADESH_DIVISIONS.map((division) => ({
    division,
    districts: BANGLADESH_DISTRICTS.filter((d) => d.division === division.name),
  }));
}

/**
 * Helper to check if a location is in Dhaka City
 */
export function isDhakaCity(districtName: string, thanaName?: string): boolean {
  if (!districtName) return false;
  const dNorm = districtName.trim().toLowerCase();
  if (dNorm !== 'dhaka' && dNorm !== 'ঢাকা' && dNorm !== 'dhaka city') return false;

  if (!thanaName) return true;
  const tNorm = thanaName.trim().toLowerCase();

  const dhakaDist = BANGLADESH_DISTRICTS.find((d) => d.name === 'Dhaka');
  if (!dhakaDist) return true;

  const foundThana = dhakaDist.thanas.find(
    (t) =>
      t.name.toLowerCase() === tNorm ||
      t.nameBn.toLowerCase() === tNorm ||
      t.aliases?.some((a) => a.toLowerCase() === tNorm)
  );

  if (foundThana) {
    return Boolean(foundThana.isDhakaCity);
  }
  return true;
}

/**
 * Helper to check if a location is in Sub-Dhaka
 */
export function isSubDhaka(districtName: string, thanaName?: string): boolean {
  if (!districtName) return false;
  const dNorm = districtName.trim().toLowerCase();

  if (
    dNorm === 'gazipur' ||
    dNorm === 'গাজীপুর' ||
    dNorm === 'gazipur city' ||
    dNorm === 'narayanganj' ||
    dNorm === 'নারায়ণগঞ্জ' ||
    dNorm === 'narayanganj city'
  ) {
    return true;
  }

  if (dNorm === 'dhaka' || dNorm === 'ঢাকা' || dNorm === 'dhaka city') {
    if (!thanaName) return false;
    const tNorm = thanaName.trim().toLowerCase();
    const dhakaDist = BANGLADESH_DISTRICTS.find((d) => d.name === 'Dhaka');
    if (dhakaDist) {
      const found = dhakaDist.thanas.find(
        (t) =>
          t.name.toLowerCase() === tNorm ||
          t.nameBn.toLowerCase() === tNorm ||
          t.aliases?.some((a) => a.toLowerCase() === tNorm)
      );
      return Boolean(found?.isSubDhaka);
    }
  }

  return false;
}
