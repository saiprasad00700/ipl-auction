// IPL 2026 official retention list (announced 15 Nov 2025).
// Source: https://www.iplt20.com/news/article/tata-ipl-2026-player-retentions-announced
// These are retention-window names, not a claim that each player remained
// contracted through 2027. MINI AUCTION filters retired/ineligible players separately.
export const IPL_2026_RETAINED_BY_FRANCHISE = Object.freeze({
  CSK: ["Anshul Kamboj","Gurjapneet Singh","Jamie Overton","Mukesh Choudhary","Nathan Ellis","Noor Ahmad","Ramakrishna Ghosh","Sanju Samson","Ruturaj Gaikwad","Shivam Dube","Shreyas Gopal","Syed Khaleel Ahmed","Ayush Mhatre","Dewald Brevis","Urvil Patel"],
  DC: ["Abhishek Porel","Ajay Mandal","Ashutosh Sharma","Axar Patel","Dushmantha Chameera","Karun Nair","KL Rahul","Kuldeep Yadav","Madhav Tiwari","Mitchell Starc","Mukesh Kumar","Nitish Rana","Sameer Rizvi","T. Natarajan","Tripurana Vijay","Tristan Stubbs","Vipraj Nigam"],
  GT: ["Anuj Rawat","Glenn Phillips","Gurnoor Singh Brar","Ishant Sharma","Jayant Yadav","Jos Buttler","Kagiso Rabada","Kumar Kushagra","Manav Suthar","Mohammad Siraj","Mohd. Arshad Khan","Nishant Sindhu","Prasidh Krishna","R. Sai Kishore","Rahul Tewatia","Rashid Khan","Sai Sudharsan","Shahrukh Khan","Shubman Gill","Washington Sundar"],
  KKR: ["Ajinkya Rahane","Angkrish Raghuvanshi","Anukul Roy","Harshit Rana","Manish Pandey","Ramandeep Singh","Rinku Singh","Rovman Powell","Sunil Narine","Umran Malik","Vaibhav Arora","Varun Chakaravarthy"],
  LSG: ["Abdul Samad","Aiden Markram","Akash Singh","Arjun Tendulkar","Arshin Kulkarni","Avesh Khan","Ayush Badoni","Digvesh Rathi","Himmat Singh","Manimaran Siddharth","Matthew Breetzke","Mayank Yadav","Mohammed Shami","Mitchell Marsh","Mohsin Khan","Nicholas Pooran","Prince Yadav","Rishabh Pant","Shahbaz Ahmed"],
  MI: ["Allah Ghazanfar","Ashwani Kumar","Corbin Bosch","Deepak Chahar","Hardik Pandya","Jasprit Bumrah","Mayank Markande","Mitchell Santner","Naman Dhir","Raghu Sharma","Raj Angad Bawa","Robin Minz","Rohit Sharma","Ryan Rickelton","Shardul Thakur","Sherfane Rutherford","Suryakumar Yadav","Tilak Varma","Trent Boult","Will Jacks"],
  PBKS: ["Arshdeep Singh","Azmatullah Omarzai","Harnoor Pannu","Harpreet Brar","Lockie Ferguson","Marco Jansen","Marcus Stoinis","Mitch Owen","Musheer Khan","Nehal Wadhera","Prabhsimran Singh","Priyansh Arya","Pyla Avinash","Shashank Singh","Shreyas Iyer","Suryansh Shedge","Vishnu Vinod","Vyshak Vijaykumar","Xavier Bartlett","Yash Thakur","Yuzvendra Chahal"],
  RCB: ["Abhinandan Singh","Bhuvneshwar Kumar","Devdutt Padikkal","Jacob Bethell","Jitesh Sharma","Josh Hazlewood","Krunal Pandya","Nuwan Thushara","Phil Salt","Rajat Patidar","Rasikh Dar","Romario Shepherd","Suyash Sharma","Swapnil Singh","Tim David","Virat Kohli","Yash Dayal"],
  RR: ["Dhruv Jurel","Donovan Ferreira","Jofra Archer","Kwena Maphaka","Lhuan-Dre Pretorious","Nandre Burger","Ravindra Jadeja","Riyan Parag","Sam Curran","Sandeep Sharma","Shimron Hetmyer","Shubham Dubey","Tushar Deshpande","Vaibhav Suryavanshi","Yashaswi Jaiswal","Yudhvir Charak"],
  SRH: ["Abhishek Sharma","Aniket Verma","Brydon Carse","Eshan Malinga","Harsh Dubey","Harshal Patel","Heinrich Klaasen","Ishan Kishan","Jaydev Unadkat","Kamindu Mendis","Nitish Kumar Reddy","Pat Cummins","Smaran Ravichandaran","Travis Head","Zeeshan Ansari"]
});

export const IPL_2027_REMAINING_PURSE_CRORE = Object.freeze({
  CSK: 28.05, DC: 39.50, GT: 8.75, KKR: 41.65, LSG: 47.45,
  MI: 32.60, PBKS: 18.60, RCB: 14.15, RR: 27.05, SRH: 40.15
});

// Explicitly exclude the retired Dhoni from this game mode, despite his name
// appearing in the historical CSK retention announcement.
export const MINI_AUCTION_RETIRED_EXCLUSIONS = Object.freeze(["MS Dhoni","Mahendra Singh Dhoni"]);
export const normalizePlayerName = (name) => String(name || "").normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").replace(/[^a-z0-9]/gi,"").toLowerCase();
