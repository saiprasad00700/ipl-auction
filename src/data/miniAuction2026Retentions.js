// Official IPL 2027 retained rosters and auction purse remaining.
 // Source: https://www.iplt20.com/news/article/tata-ipl-2027-player-retentions-announced
// This is a 2027 baseline (retention announcements published 18 Nov 2026).
export const IPL_2026_RETAINED_BY_FRANCHISE = Object.freeze({
 CSK:["Akeal Hosein","Anshul Kamboj","Ayush Mhatre","Dewald Brevis","Gurjapneet Singh","Jack Edwards","Jamie Overton","Kartik Sharma","Liam Livingstone","Mukesh Choudhary","Noor Ahmad","Rahul Chahar","Ramakrishna Ghosh","Ruturaj Gaikwad","Sanju Samson","Sarfaraz Khan","Shivam Dube","Shreyas Gopal","Urvil Patel"],
 DC:["Ashutosh Sharma","Auqib Dar","Axar Patel","David Miller","KL Rahul","Kyle Jamieson","Lungisani Ngidi","Madhav Tiwari","Mukesh Kumar","Prithvi Shaw","Rishabh Pant","Sameer Rizvi","Tripurana Vijay","Tristan Stubbs","Vipraj Nigam","Zeeshan Ansari"],
 GT:["Anuj Rawat","Ashok Sharma","Glenn Phillips","Gurnoor Singh Brar","Harshal Patel","Jason Holder","Jayant Yadav","Jos Buttler","Kagiso Rabada","Kumar Kushagra","Manav Suthar","Mohammad Siraj","Mohd. Arshad Khan","Nishant Sindhu","Prasidh Krishna","R. Sai Kishore","Rahul Tewatia","Rashid Khan","Sai Sudharsan","Shubman Gill","Tom Banton","Washington Sundar"],
 KKR:["Angkrish Raghuvanshi","Anukul Roy","Cameron Green","Finn Allen","Harshit Rana","Kartik Tyagi","Manish Pandey","Prashant Solanki","Ramandeep Singh","Rinku Singh","Rovman Powell","Sarthak Ranjan","Saurabh Dubey","Sunil Narine","Tim Seifert","Vaibhav Arora","Varun Chakaravarthy"],
 LSG:["Abdul Samad","Aiden Markram","Akash Singh","Akshat Raghuwanshi","Arjun Tendulkar","Arshin Kulkarni","Ayush Badoni","Digvesh Rathi","Josh Inglis","Kuldeep Yadav","Mayank Yadav","Mitchell Marsh","Mohsin Khan","Mukul Choudhary","Nicholas Pooran","Prince Yadav","Sam Curran","Shahbaz Ahmed"],
 MI:["Arshdeep Singh","Ashwani Kumar","Corbin Bosch","Jasprit Bumrah","Mitchell Santner","Naman Dhir","Quinton de Kock","Raghu Sharma","Raj Angad Bawa","Rohit Sharma","Ryan Rickelton","Shardul Thakur","Sherfane Rutherford","Suryakumar Yadav","Tilak Varma","Will Jacks"],
 PBKS:["Azmatullah Omarzai","Ben Dwarshuis","Cooper Connolly","Hardik Pandya","Harnoor Pannu","Harpreet Brar","Marco Jansen","Marcus Stoinis","Musheer Khan","Prabhsimran Singh","Priyansh Arya","Shashank Singh","Shreyas Iyer","Suryansh Shedge","Vishnu Vinod","Vyshak Vijaykumar","Xavier Bartlett","Yash Thakur","Yuzvendra Chahal"],
 RR:["Aman Rao Perala","Brijesh Sharma","Dasun Shanaka","Dhruv Jurel","Donovan Ferreira","Jofra Archer","Lhuan-dre Pretorius","Manimaran Siddharth","Mohammed Shami","Nandre Burger","Ravi Bishnoi","Ravindra Jadeja","Riyan Parag","Sandeep Sharma","Shubham Dubey","Sushant Mishra","Vaibhav Sooryavanshi","Yash Raj Punja","Yashasvi Jaiswal"],
 RCB:["Abhinandan Singh","Bhuvneshwar Kumar","Devdutt Padikkal","Jacob Duffy","Jordan Cox","Josh Hazlewood","Jitesh Sharma","Kanishk Chouhan","Krunal Pandya","Nuwan Thushara","Phil Salt","Rajat Patidar","Rasikh Dar","Romario Shepherd","Suyash Sharma","Tim David","Venkatesh Iyer","Vicky Ostwal","Virat Kohli","Yash Dayal"],
 SRH:["Abhishek Sharma","Aniket Verma","Brydon Carse","Eshan Malinga","Harsh Dubey","Heinrich Klaasen","Ishan Kishan","Khaleel Ahmed","Krains Fuletra","Nathan Ellis","Nitish Kumar Reddy","Pat Cummins","Praful Hinge","Sakib Hussain","Salil Arora","Shivang Kumar","Smaran Ravichandran","T. Natarajan"]
});
export const IPL_2027_REMAINING_PURSE_CRORE = Object.freeze({CSK:28.05,DC:39.50,GT:8.75,KKR:41.65,LSG:47.45,MI:32.60,PBKS:18.60,RCB:14.15,RR:27.05,SRH:40.15});
// Compatibility export used by AuctionContext; now correctly points to 2027 purse.
export const IPL_2026_RETAINED_PURSE_LEFT_CRORE = IPL_2027_REMAINING_PURSE_CRORE;
export const MINI_AUCTION_RETIRED_EXCLUSIONS = Object.freeze(["MS Dhoni","Mahendra Singh Dhoni"]);
export const normalizePlayerName = (name) => String(name || "").normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").replace(/[^a-z0-9]/gi,"").toLowerCase();
